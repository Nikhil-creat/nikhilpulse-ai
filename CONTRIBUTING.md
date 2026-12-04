# Contributing
1. Branch from `main`.
2. `cd backend && python -m pytest -q`
3. `cd frontend && npm run build && npm run typecheck`
4. Open a pull request; CI builds the full Docker stack and runs the browser smoke test.
