import os
import tempfile

tmp = tempfile.mkdtemp()
os.environ.update(DATABASE_URL=f"sqlite+aiosqlite:///{tmp}/t.db", USE_CHROMA="false", LOCAL_MODE="true", REDIS_URL="",
                  CHROMA_DIR=f"{tmp}/chroma", DAEMON_TOKEN="test-token", GROQ_API_KEY="", GEMINI_API_KEY="")

import pytest
from fastapi.testclient import TestClient
from app.main import app


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c
