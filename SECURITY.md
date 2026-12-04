# Security

- JWT access tokens, rotating single-use refresh tokens, bcrypt passwords.
- BYOK keys encrypted with Fernet and never returned by the API.
- Rate limits on auth and LLM routes; Pydantic validation everywhere.
- WebSocket Origin check, Host allowlist (DNS rebinding), CORS allowlist, security headers.
- Containers run as non-root (backend, frontend); ports bind to 127.0.0.1.

## Known limits
- `LOCAL_MODE=true` means no login. Keep it on localhost only.
- Browser tokens are kept in localStorage.
- Prompt-injection filtering is a basic pattern filter; the real control is tool validation.
- `/metrics` is unauthenticated; block it at your proxy.
- Webhooks may reach LAN hosts by design (smart home).
- No third-party security audit has been done.

Report issues privately through GitHub security advisories.
