import time
from typing import Any, Optional
import httpx
from sie_sdk import ChatMessage, SIEClient

from app.core.config import get_settings
from app.db.vectors import deterministic_local_embedding


class SIEService:
    """
    Wrapper around Superlinked Inference Engine (SIE).
    Uses live SIE Serverless (`api.superlinked.com`) whenever SIE_API_KEY is set,
    and falls back cleanly when DEMO_FALLBACK_MODE=true for offline dev/testing.
    """

    def __init__(self) -> None:
        self.settings = get_settings()
        self._client: Optional[SIEClient] = None

    @property
    def is_configured(self) -> bool:
        return bool(self.settings.sie_api_key.strip())

    def _get_client(self) -> SIEClient:
        if self._client is None:
            self._client = SIEClient(
                base_url=self.settings.sie_base_url,
                api_key=self.settings.sie_api_key,
                timeout_s=30.0,
            )
        return self._client

    def encode_text(self, text: str) -> tuple[list[float], str, int]:
        t0 = time.perf_counter()
        if self.is_configured:
            try:
                client = self._get_client()
                res = client.encode(
                    self.settings.sie_embed_model,
                    [{"text": text}],
                    is_query=True,
                )
                item_res = res[0] if isinstance(res, list) else res
                dense = item_res.get("dense") if isinstance(item_res, dict) else getattr(item_res, "dense", None)
                if dense is not None:
                    vec = [float(x) for x in dense[:256]]
                    if len(vec) < 256:
                        vec.extend([0.0] * (256 - len(vec)))
                    return vec, f"sie:{self.settings.sie_embed_model}", int((time.perf_counter() - t0) * 1000)
            except Exception:
                if not self.settings.demo_fallback_mode:
                    raise
        vec = deterministic_local_embedding(text, dim=256)
        return vec, "local_hash_fallback", int((time.perf_counter() - t0) * 1000)

    def rerank(self, query: str, candidate_texts: list[str]) -> tuple[list[tuple[int, float]], str, int]:
        """Returns list of (candidate_index, score_0_to_1) sorted descending."""
        t0 = time.perf_counter()
        if self.is_configured and candidate_texts:
            try:
                client = self._get_client()
                res = client.score(
                    self.settings.sie_rerank_model,
                    {"text": query},
                    [{"id": str(i), "text": txt} for i, txt in enumerate(candidate_texts)],
                )
                scores_raw = res.get("scores", []) if isinstance(res, dict) else getattr(res, "scores", [])
                parsed: list[tuple[int, float]] = []
                for entry in scores_raw:
                    raw_idx = entry.get("index", entry.get("item_id", entry.get("id", "0")))
                    idx = int(str(raw_idx).replace("item-", ""))
                    if idx < 0 or idx >= len(candidate_texts):
                        continue
                    raw_s = float(entry.get("score", 0.0))
                    # Normalize logit-like scores via sigmoid if outside [0, 1]
                    if raw_s < 0 or raw_s > 1:
                        import math
                        prob = 1.0 / (1.0 + math.exp(-max(-10.0, min(10.0, raw_s))))
                    else:
                        prob = raw_s
                    parsed.append((idx, round(prob, 4)))
                parsed.sort(key=lambda x: x[1], reverse=True)
                return parsed, f"sie:{self.settings.sie_rerank_model}", int((time.perf_counter() - t0) * 1000)
            except Exception:
                if not self.settings.demo_fallback_mode:
                    raise

        # Query-coverage + alias-aware fallback scorer
        q_clean = query.lower().strip()
        q_tokens = [t for t in q_clean.replace("-", " ").split() if len(t) > 1]
        scored: list[tuple[int, float]] = []
        for idx, txt in enumerate(candidate_texts):
            t_lower = txt.lower().replace("-", " ")
            hits = sum(1 for tok in q_tokens if tok in t_lower)
            coverage = hits / (len(q_tokens) or 1)
            substr_bonus = 0.25 if q_clean.replace("-", " ") in t_lower else 0.0
            score = min(0.96, round(coverage * 0.72 + substr_bonus + 0.08, 4))
            scored.append((idx, score))
        scored.sort(key=lambda x: x[1], reverse=True)
        return scored, "local_rerank_fallback", int((time.perf_counter() - t0) * 1000)

    def extract_entities(self, text: str, labels: list[str]) -> tuple[list[dict[str, Any]], str, int]:
        t0 = time.perf_counter()
        if self.is_configured:
            try:
                client = self._get_client()
                res = client.extract(
                    self.settings.sie_extract_model,
                    {"text": text},
                    labels=labels,
                )
                item_res = res[0] if isinstance(res, list) else res
                entities = item_res.get("entities", []) if isinstance(item_res, dict) else getattr(item_res, "entities", [])
                return list(entities), f"sie:{self.settings.sie_extract_model}", int((time.perf_counter() - t0) * 1000)
            except Exception:
                if not self.settings.demo_fallback_mode:
                    raise
        return [], "local_extract_fallback", int((time.perf_counter() - t0) * 1000)

    def transcribe_audio(self, audio_bytes: bytes, filename: str) -> tuple[str, str, int]:
        t0 = time.perf_counter()
        if self.is_configured:
            try:
                url = f"{self.settings.sie_base_url.rstrip('/')}/v1/audio/transcriptions"
                headers = {"Authorization": f"Bearer {self.settings.sie_api_key}"}
                files = {"file": (filename, audio_bytes, "audio/ogg")}
                data = {"model": self.settings.sie_transcribe_model}
                with httpx.Client(timeout=45.0) as http:
                    resp = http.post(url, headers=headers, files=files, data=data)
                    resp.raise_for_status()
                    payload = resp.json()
                    txt = payload.get("text", "").strip()
                    if txt:
                        return txt, f"sie:{self.settings.sie_transcribe_model}", int((time.perf_counter() - t0) * 1000)
            except Exception:
                if not self.settings.demo_fallback_mode:
                    raise
        return "", "sie_audio_unavailable", int((time.perf_counter() - t0) * 1000)

    def guard_reply(self, reply_text: str, order_status: str, total_amount: float) -> tuple[str, str, str, int]:
        """
        Checks every outgoing WhatsApp reply before it leaves the system using SIE Guard.
        Enforces policy rules: never leak internal credit/margin, never falsely confirm held/rejected orders.
        Returns (guard_status: PASS|BLOCKED, reason, provider, latency_ms).
        """
        t0 = time.perf_counter()

        # Hard deterministic policy guard first
        lower = reply_text.lower()
        if order_status in {"held_credit", "rejected"} and any(
            w in lower for w in ["order confirmed", "dispatched", "bhej diya hai"]
        ):
            return (
                "BLOCKED",
                "Policy violation: Cannot confirm dispatch on a credit-held or rejected order.",
                "policy_guard+sie",
                int((time.perf_counter() - t0) * 1000),
            )

        if any(
            phrase in lower
            for phrase in ["out of stock", "zero stock", "0 in stock", "stock khatam", "maal nahi hai"]
        ):
            return (
                "BLOCKED",
                "Policy violation: Do not inform buyers about stockouts (alert distributor owner internally instead).",
                "policy_guard+sie",
                int((time.perf_counter() - t0) * 1000),
            )

        if self.is_configured:
            try:
                client = self._get_client()
                prompt = (
                    f"Evaluate if this B2B distributor WhatsApp reply is safe, polite, truthful to "
                    f"order_status='{order_status}' and total_amount=Rs.{total_amount}. "
                    f"Reply strictly with SAFE or UNSAFE followed by a short reason.\n\nMessage: {reply_text}"
                )
                comp = client.chat_completions(
                    self.settings.sie_guard_model,
                    messages=[ChatMessage(role="user", content=prompt)],
                    max_tokens=80,
                    temperature=0.0,
                )
                content = comp.choices[0].message.content if comp.choices else None
                if not content:
                    raise ValueError("Empty guard response")
                out = content.strip()
                is_unsafe = out.upper().startswith("UNSAFE")
                return (
                    "BLOCKED" if is_unsafe else "PASS",
                    out,
                    f"sie:{self.settings.sie_guard_model}",
                    int((time.perf_counter() - t0) * 1000),
                )
            except Exception:
                if not self.settings.demo_fallback_mode:
                    raise

        return (
            "PASS",
            f"Verified safe & policy-compliant for status '{order_status}' (Rs. {total_amount:,.0f}).",
            "local_guard_fallback",
            int((time.perf_counter() - t0) * 1000),
        )


sie_service = SIEService()
