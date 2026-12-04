"""Hybrid retrieval (BM25 + vectors) over the bundled knowledge packs and user telemetry."""
import hashlib
import json
import logging
import math
import re
from collections import Counter
from pathlib import Path
from ..config import get_settings

log = logging.getLogger("rag")
KNOWLEDGE = Path(__file__).parent / "knowledge"
STOP = set("a an and are as at be but by do does for from how i if in is it my of on or so the to was what when why with you your after me".split())
INJECTION = re.compile(r"(ignore (all |any )?(previous|prior|above) (instructions|prompts)|system prompt|you are now|</?(system|assistant|tool)>)", re.I)


def sanitize(text: str) -> str:
    return INJECTION.sub("[removed]", "".join(c for c in text if c.isprintable() or c in "\n\t"))[:2000]


def stem(word: str) -> str:
    for suffix in ("ing", "es", "ed", "s"):
        if word.endswith(suffix) and len(word) - len(suffix) >= 3:
            return word[: -len(suffix)]
    return word


def tokenize(text: str) -> list[str]:
    return [stem(w) for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in STOP]


def load_chunks() -> list[dict]:
    chunks = []
    for path in sorted(KNOWLEDGE.glob("*.md")):
        _, front, body = path.read_text(encoding="utf-8").split("---", 2)
        source = front.split("source:")[1].strip()
        for i, section in enumerate(s for s in re.split(r"^## ", body, flags=re.M) if s.strip()):
            title, text = section.split("\n", 1)
            chunks.append({"id": f"{path.stem}-{i}", "source": source, "title": title.strip(), "text": text.strip()})
    for path in sorted(KNOWLEDGE.glob("*.json")):
        pack = json.loads(path.read_text(encoding="utf-8"))
        chunks += [{"id": f"{path.stem}-{i}", "source": pack["source"], **c} for i, c in enumerate(pack["chunks"])]
    return chunks


class HashEmbedder:
    """Dependency-free lexical embedding, used when sentence-transformers is absent."""
    name = "hash-512"

    def __call__(self, texts: list[str]) -> list[list[float]]:
        out = []
        for t in texts:
            v = [0.0] * 512
            for w in tokenize(t):
                v[int(hashlib.md5(w.encode()).hexdigest(), 16) % 512] += 1
            n = math.sqrt(sum(x * x for x in v)) or 1
            out.append([x / n for x in v])
        return out


def make_embedder():
    try:
        from sentence_transformers import SentenceTransformer
        model = SentenceTransformer("all-MiniLM-L6-v2")

        def embed(texts):
            return model.encode(texts, normalize_embeddings=True).tolist()

        embed.name = "all-MiniLM-L6-v2"
        return embed
    except Exception as exc:
        log.warning("sentence-transformers unavailable (%s); using lexical embeddings", type(exc).__name__)
        return HashEmbedder()


class RagEngine:
    def __init__(self) -> None:
        self.chunks: list[dict] = []
        self.embed = None
        self.vectors: list[list[float]] = []
        self.client = None
        self.collection = None
        self.backend = "memory"

    def ingest(self) -> int:
        self.chunks = load_chunks()
        self.embed = make_embedder()
        texts = [f"{c['title']}. {c['text']}" for c in self.chunks]
        self.vectors = self.embed(texts)
        self.docs = [Counter(tokenize(t)) for t in texts]
        if get_settings().use_chroma:
            try:
                import chromadb
                from chromadb.config import Settings as ChromaSettings
                self.client = chromadb.PersistentClient(path=get_settings().chroma_dir, settings=ChromaSettings(anonymized_telemetry=False))
                suffix = self.embed.name.replace(".", "-")
                self.collection = self.client.get_or_create_collection(f"knowledge-{suffix}", metadata={"hnsw:space": "cosine"}, embedding_function=None)
                self.collection.upsert(ids=[c["id"] for c in self.chunks], embeddings=self.vectors, documents=texts)
                self.backend = "chromadb"
            except Exception as exc:
                log.warning("ChromaDB unavailable: %s", exc)
                self.client = self.collection = None
        return len(self.chunks)

    def _vector_scores(self, query: str) -> dict[str, float]:
        q = self.embed([query])[0]
        if self.collection is not None:
            res = self.collection.query(query_embeddings=[q], n_results=len(self.chunks))
            return {i: 1 - d for i, d in zip(res["ids"][0], res["distances"][0])}
        return {c["id"]: sum(a * b for a, b in zip(q, v)) for c, v in zip(self.chunks, self.vectors)}

    def _bm25(self, query: str) -> dict[str, float]:
        n = len(self.docs)
        avg = sum(sum(d.values()) for d in self.docs) / n
        scores = {}
        for c, d in zip(self.chunks, self.docs):
            s, length = 0.0, sum(d.values())
            for term in set(tokenize(query)):
                df = sum(1 for x in self.docs if term in x)
                if d[term]:
                    idf = math.log(1 + (n - df + 0.5) / (df + 0.5))
                    s += idf * d[term] * 2.5 / (d[term] + 1.5 * (0.25 + 0.75 * length / avg))
            scores[c["id"]] = s
        return scores

    def retrieve(self, query: str, k: int = 4) -> list[dict]:
        if not self.chunks:
            self.ingest()
        vec, lex = self._vector_scores(query), self._bm25(query)
        top = max(lex.values()) or 1
        ranked = sorted(self.chunks, key=lambda c: -(0.5 * vec.get(c["id"], 0) + 0.5 * lex[c["id"]] / top))
        return [{**c, "score": round(0.5 * vec.get(c["id"], 0) + 0.5 * lex[c["id"]] / top, 3)} for c in ranked[:k]]

    def remember_fatigue(self, user_id: int, day: str, summary: str) -> None:
        """Per-user fatigue embeddings, kept in a separate collection per account."""
        if self.client is None:
            return
        col = self.client.get_or_create_collection(f"user-{user_id}-{self.embed.name.replace('.', '-')}", embedding_function=None)
        col.upsert(ids=[day], embeddings=self.embed([summary]), documents=[summary])

    def recall_fatigue(self, user_id: int, query: str) -> list[str]:
        if self.client is None:
            return []
        col = self.client.get_or_create_collection(f"user-{user_id}-{self.embed.name.replace('.', '-')}", embedding_function=None)
        count = col.count()
        return col.query(query_embeddings=self.embed([query]), n_results=min(3, count))["documents"][0] if count else []

    def forget_user(self, user_id: int) -> None:
        if self.client is None:
            return
        try:
            self.client.delete_collection(f"user-{user_id}-{self.embed.name.replace('.', '-')}")
        except Exception:
            log.info("No vector collection to purge for user %s", user_id)


rag = RagEngine()
