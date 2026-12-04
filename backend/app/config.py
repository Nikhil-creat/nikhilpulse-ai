from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "sqlite+aiosqlite:///./nikhilpulse.db"
    redis_url: str = ""
    secret_key: str = "dev-only-change-me-dev-only-change-me"
    fernet_key: str = ""
    local_mode: bool = True
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    allowed_hosts: str = "localhost,127.0.0.1,backend,testserver"
    daemon_token: str = "change-me-daemon-token"
    chroma_dir: str = "./chroma_data"
    use_chroma: bool = True
    groq_api_key: str = ""
    gemini_api_key: str = ""
    access_minutes: int = 30
    refresh_days: int = 14
    auto_create_tables: bool = True

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if not s.local_mode and (s.secret_key.startswith("dev-only") or len(s.secret_key) < 32):
        raise RuntimeError("Set a strong SECRET_KEY (32+ chars) when LOCAL_MODE=false")
    return s
