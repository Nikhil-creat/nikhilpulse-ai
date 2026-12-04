# Architecture

```mermaid
flowchart LR
  subgraph Browser
    CAM[Webcam] --> MP[MediaPipe Face Landmarker]
    UI[Next.js HUD + Zustand] --> IDB[(IndexedDB queue)]
  end
  DAEMON[OS daemon] -- /ws/daemon --> API
  MCP[MCP server] -- REST --> API
  MP -- landmarks only, /ws/telemetry --> API[FastAPI]
  UI <-- REST, /ws/alerts --> API
  API --> VIS[cnn_vision + blink CNN ONNX]
  API --> RAG[RAG: BM25 + ChromaDB]
  API --> AG[Observer → Planner → Enforcer]
  AG --> LLM[Groq / Gemini]
  API --> PG[(PostgreSQL)]
  API <--> REDIS[(Redis)]
  REDIS <--> CEL[Celery worker + beat]
  PROM[Prometheus] --> API
  GRAF[Grafana] --> PROM
```

## Decisions
| Decision | Reason | Trade-off |
|---|---|---|
| Landmarks computed in the browser | Video never leaves the page | Throttled background tabs cannot count blinks |
| Server-authoritative timer persisted as JSON | Survives restarts | One API process only (in-memory locks and sockets) |
| Agent proposals need approval | A model should not silently rewrite the user's schedule | One extra click |
| Tool arguments validated by Pydantic plus preconditions | Model output is untrusted | Some model requests are refused |
| Offline rule fallback | Works with no API key | Not conversational |
| API process is the only Chroma writer | Embedded Chroma is not multi-process safe | Digests are embedded on the next coach request |
