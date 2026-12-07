import os
from pathlib import Path
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = f"sqlite+aiosqlite:///{ROOT_DIR / 'backend' / 'orderdesk.db'}"

    # Superlinked Inference Engine (Mandatory Sponsor)
    sie_api_key: str = ""
    sie_base_url: str = "https://api.superlinked.com"
    sie_embed_model: str = "Qwen/Qwen3-Embedding-4B"
    sie_rerank_model: str = "Qwen/Qwen3-Reranker-0.6B"
    sie_extract_model: str = "fastino/gliner2-large-v1"
    sie_transcribe_model: str = "openai/whisper-large-v3-turbo"
    sie_guard_model: str = "Qwen/Qwen3Guard-Gen-4B"
    sie_chat_model: str = "Qwen/Qwen3.5-4B"

    # Google Gemini (Context Gatekeeper + Multimodal Fallback)
    gemini_api_key: str = ""
    gemini_decision_model: str = "gemini-decision-1"
    gemini_fast_model: str = "gemini-3.5-flash-lite"
    gemini_multimodal_model: str = "gemini-3.5-flash"

    # Optional Kiro / Custom Provider Adapter
    kiro_api_key: str = ""
    kiro_endpoint_url: str = ""

    # Fireworks AI (sk-ft prefix)
    fireworks_api_key: str = ""
    fireworks_base_url: str = "https://api.fireworks.ai"

    # Fallback mode when API keys are not yet configured
    demo_fallback_mode: bool = True
    auto_seed_demo_data: bool = False

    wa_gateway_url: str = "http://localhost:3001"
    wa_session_id: str = "default_distributor_session"
    upload_dir: str = str(ROOT_DIR / "backend" / "uploads")


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    os.makedirs(settings.upload_dir, exist_ok=True)
    return settings
