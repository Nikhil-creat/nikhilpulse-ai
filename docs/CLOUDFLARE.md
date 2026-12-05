# Deploy on Cloudflare (Workers free plan)

`edge/` is a TypeScript version of the backend that runs on Cloudflare. The Python stack is unchanged.

| Python stack | Cloudflare edge |
|---|---|
| FastAPI | Worker (`edge/src/index.ts`) |
| PostgreSQL | D1 `nikhilpulse-db` |
| Redis cache | KV `nikhilpulse-cache` |
| Celery timers + WebSockets | One Durable Object per user, with alarms |
| Next.js server | Workers Static Assets (static export) |
| ChromaDB | BM25, plus Workers AI embeddings cached in KV |
| Offline coach | Workers AI, or your own Groq / Gemini key |
| Scheduled cleanup | Cron Trigger, daily at 02:00 IST |

## Deploy from a phone

1. Push this repository to GitHub.
2. Open dash.cloudflare.com, then **Workers & Pages** → **Create application** → import a GitHub repository.
3. Pick `nikhilpulse-ai` and set:

   | Setting | Value |
   |---|---|
   | Project name | `nikhilpulse-ai` (must match `edge/wrangler.jsonc`) |
   | Root directory | `edge` |
   | Build command | `npm run build` |
   | Deploy command | `npx wrangler deploy` |

4. Select **Deploy**. Later pushes to `main` redeploy automatically.
5. Open the `workers.dev` address shown, then check `/api/health`.

The D1 database and KV namespace IDs are already in `edge/wrangler.jsonc`. Tables are created on the first request.
To deploy a fork in another account, create your own D1 and KV and replace the two IDs.

Optional: add a secret named `SECRET` (long random text) under the Worker's **Settings** → **Variables and Secrets**
before the first visit. Without it, a key is generated and stored in D1. Changing it later signs everyone out
and makes saved API keys unreadable.

## Differences from the Python version

- No sign-up. Each browser gets a guest account; clearing site data loses access to its history.
- Teams join through a shared team code (up to 8 members shown).
- The OS daemon and MCP server are not supported.
- With Workers AI, tools are chosen by rules and the model writes the answer. Groq and Gemini keys use model tool calling.
- Webhooks must be public `https` addresses.
- Posture calibration and blink history can reset if the Durable Object is evicted from memory.
- Not used: R2, Queues, Workflows, Vectorize, Containers, Turnstile.

## Free plan limits

The free plan has daily quotas for Worker requests, D1, KV, Durable Objects and Workers AI, and a 10 ms CPU limit
per Worker request. This suits a portfolio demo and a few users. Check Cloudflare's pricing pages for current figures.
AI use is capped in code at 25 requests per user and 300 in total per day.

## Local development

```bash
cd edge
npm ci
npm test && npm run typecheck
npm run build
npx wrangler dev   # the AI binding needs `npx wrangler login`
```
