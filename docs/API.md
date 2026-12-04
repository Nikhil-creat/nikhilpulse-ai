# API reference

Generated from the OpenAPI schema. Interactive docs: `/docs`.

| Method | Path | Tag |
|---|---|---|
| GET | `/api/auth/mode` | auth |
| GET | `/api/auth/me` | auth |
| POST | `/api/auth/register` | auth |
| POST | `/api/auth/login` | auth |
| POST | `/api/auth/refresh` | auth |
| GET | `/api/health` | system |
| GET | `/api/rules` | rules |
| PUT | `/api/rules` | rules |
| GET | `/api/timer` | timer |
| POST | `/api/timer` | timer |
| POST | `/api/activity` | activity |
| GET | `/api/analytics` | analytics |
| GET | `/api/export/csv` | export |
| GET | `/api/export/pdf` | export |
| GET | `/api/export/json` | export |
| DELETE | `/api/data` | export |
| GET | `/api/keys` | keys |
| PUT | `/api/keys` | keys |
| POST | `/api/keys/test` | keys |
| DELETE | `/api/keys/{provider}` | keys |
| POST | `/api/coach/chat` | coach |
| POST | `/api/coach/stream` | coach |
| GET | `/api/insights` | analytics |
| GET | `/api/audit` | analytics |
| POST | `/api/demo/seed` | system |
| GET | `/api/knowledge` | coach |
| PUT | `/api/team/profile` | team |
| GET | `/api/team` | team |

## WebSockets
| Path | Purpose |
|---|---|
| `/ws/telemetry` | timer ticks, ping, vision landmarks |
| `/ws/alerts` | break and agent alerts |
| `/ws/daemon` | OS activity (`x-daemon-token` header) |
