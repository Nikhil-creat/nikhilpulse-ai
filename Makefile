up:
	./setup.sh
down:
	docker compose down
logs:
	docker compose logs -f
migrate:
	docker compose exec backend alembic upgrade head
seed:
	docker compose exec backend python -c "from app.ai.rag_engine import rag; print(rag.ingest(), rag.backend)"
test:
	cd backend && python -m pytest -q
daemon:
	pip install -r daemon/requirements.txt && . ./.env && python daemon/nikhilpulse_daemon.py --token $$DAEMON_TOKEN
