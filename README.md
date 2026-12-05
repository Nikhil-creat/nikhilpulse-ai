# NikhilPulse AI v4.0

![CI](https://github.com/Nikhil-creat/nikhilpulse-ai/actions/workflows/ci.yml/badge.svg)

Privacy-first screen-on time, eye-health and ergonomics platform. Wellness tool, not a medical device.

## Deploy on Cloudflare

A TypeScript edge version in `edge/` runs on Workers, D1, KV, Durable Objects and Workers AI. See [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md).

## Launch (Docker)
```sh
./setup.sh          # creates .env with random secrets, fetches the face model, builds, starts
```
App http://localhost:3000 · API docs http://localhost:8000/docs · Prometheus :9090 · Grafana :3001

Migrations run automatically on backend start. Manual: `make migrate`, `make seed`, `make logs`, `make down`.

## Launch (without Docker, SQLite)
```sh
cd backend && python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt          # add requirements-ml.txt for all-MiniLM-L6-v2
uvicorn app.main:app --port 8000
cd ../frontend && npm ci && npm run dev  # second terminal
```
Redis/Celery are optional here; the footer shows them as disabled.

## OS daemon
`make daemon` (add `--tray` for a tray icon), or `pip install -r daemon/requirements.txt` then
`python daemon/nikhilpulse_daemon.py --token <DAEMON_TOKEN from .env>`.
Linux needs `xdotool` and `x11-utils` (X11; Wayland is not supported). macOS needs Accessibility permission.

## Tests
```sh
cd backend && pip install -r requirements-dev.txt && python -m pytest -q
cd frontend && npm run build && npm run typecheck
```

## Features
| Area | What you get |
|---|---|
| HUD | 3D neural core, live timer, command palette (Ctrl+K), voice commands |
| Vision | In-browser face landmarks, temporal blink CNN, posture, distance, presence |
| Eye Lab | Pursuit, saccade, near-far and blink drills |
| Coach | Streaming agent trace, hybrid RAG with citations, approval-gated proposals |
| Insights | Strain forecast, anomalies, week comparison, achievements, audit timeline |
| Platform | JWT, encrypted keys, Celery, Prometheus/Grafana, CI, MCP server, OS daemon |

## Layout
```
backend/app/    API, timer, analytics, insights, reports, worker
backend/app/ai/ cnn_vision, blink_cnn, forecast, rag_engine, agent_orchestrator
backend/ml/     blink CNN training script
frontend/       app/ (8 pages), components/, lib/
daemon/  mcp/   OS companion, MCP server
docker/  e2e/   monitoring, browser smoke test
docs/           architecture, model card, API, Termux guide
```

## MCP server
Add to an MCP client config (API must be running):
```json
{"mcpServers": {"nikhilpulse": {"command": "python", "args": ["/absolute/path/mcp/nikhilpulse_mcp.py"]}}}
```

## How vision works
MediaPipe Face Landmarker (a pretrained CNN) runs in the browser and sends 17 landmark points plus
brightness values to your backend. A small temporal CNN detects blinks; posture, distance, glare and
presence are geometry. No frames are sent or stored. See [docs/ML.md](docs/ML.md).

## Honest limits
- The blink CNN is trained and measured on synthetic data only.
- Strain, posture and distance are heuristics, not clinically validated.
- Knowledge packs are short paraphrased summaries; check them against the original publishers.
- Fullscreen-media pause needs the daemon; Wayland is not supported.
- Voice commands use the browser's speech service, which may process audio on vendor servers.

Docs: [Architecture](docs/ARCHITECTURE.md) · [Model card](docs/ML.md) · [API](docs/API.md) · [Security](SECURITY.md) · [Termux push guide](docs/TERMUX_GITHUB.md)

## Before exposing it beyond localhost
Set `LOCAL_MODE=false`, put it behind HTTPS, update `CORS_ORIGINS`, `ALLOWED_HOSTS` and
`NEXT_PUBLIC_API_URL`, and block `/metrics`. Webhooks may target LAN hosts by design.
Run a single API process (timer locks and sockets are in memory).
