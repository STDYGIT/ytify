from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    youtube_api_key: str = ""
    # Optional proxy for youtube-transcript-api on cloud datacenter IPs (e.g. Fly.io / Render)
    youtube_proxy_url: str = ""
    webshare_proxy_username: str = ""
    webshare_proxy_password: str = ""
    # Up to 5 Gemini API keys (or comma-separated GEMINI_API_KEYS) for automatic fallback & rotation
    gemini_api_key: str = ""
    gemini_api_key_2: str = ""
    gemini_api_key_3: str = ""
    gemini_api_key_4: str = ""
    gemini_api_key_5: str = ""
    gemini_api_keys: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    gemini_deep_model: str = ""
    gemini_key_cooldown_seconds: int = 60
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"

    chroma_dir: str = str(BACKEND_ROOT / "data" / "chroma")
    notes_cache_dir: str = str(BACKEND_ROOT / "data" / "notes")
    chunk_seconds: int = 45
    chunk_overlap_seconds: int = 10
    max_retrieval_chunks: int = 6

    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def gemini_key_list(self) -> list[str]:
        """Deduplicated ordered list of up to 5 configured Gemini API keys."""
        raw: list[str] = []
        if self.gemini_api_keys.strip():
            raw.extend(k.strip() for k in self.gemini_api_keys.split(","))
        for single in (
            self.gemini_api_key,
            self.gemini_api_key_2,
            self.gemini_api_key_3,
            self.gemini_api_key_4,
            self.gemini_api_key_5,
        ):
            raw.append(single.strip())

        seen: set[str] = set()
        keys: list[str] = []
        for k in raw:
            if k and k not in seen:
                seen.add(k)
                keys.append(k)
        return keys[:5]

    @property
    def resolved_gemini_deep_model(self) -> str:
        return self.gemini_deep_model.strip() or self.gemini_model

    @property
    def llm_provider(self) -> Literal["gemini", "openai", "extractive"]:
        if self.gemini_key_list:
            return "gemini"
        if self.openai_api_key.strip():
            return "openai"
        return "extractive"

    @property
    def has_youtube_api_key(self) -> bool:
        return bool(self.youtube_api_key.strip())

    @property
    def resolved_chroma_dir(self) -> Path:
        p = Path(self.chroma_dir)
        if not p.is_absolute():
            p = (BACKEND_ROOT / p).resolve()
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def resolved_notes_dir(self) -> Path:
        p = Path(self.notes_cache_dir)
        if not p.is_absolute():
            p = (BACKEND_ROOT / p).resolve()
        p.mkdir(parents=True, exist_ok=True)
        return p


settings = Settings()
