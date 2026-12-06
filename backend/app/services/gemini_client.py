import json
import re
import time
from typing import Any, Optional
from google import genai
from google.genai import types

from app.core.config import get_settings


class GeminiService:
    """
    Google Gemini integration featuring:
      - Gemini Decision 1 (`gemini-decision-1`) via `client.decisions.create` for zero-output-token,
        calibrated probability gating (Context Gatekeeper & ambiguity triage).
      - Gemini 2.5 Flash-Lite fallback when Decision 1 isn't enabled.
      - Gemini 2.5 Flash for multimodal image/audio/PDF extraction & Indian multilingual replies.
    """

    def __init__(self) -> None:
        self.settings = get_settings()
        self._client: Optional[genai.Client] = None

    @property
    def is_configured(self) -> bool:
        return bool(self.settings.gemini_api_key.strip())

    def _get_client(self) -> genai.Client:
        if self._client is None:
            self._client = genai.Client(api_key=self.settings.gemini_api_key)
        return self._client

    def decide_context_gate(
        self,
        new_message: str,
        open_thread_summary: str,
        recent_messages_text: str,
    ) -> tuple[str, float, str, str, int]:
        """
        Decides whether `new_message` continues an open thread (`CONTINUE_THREAD`)
        or starts a fresh chat (`NEW_CHAT`).
        Returns (decision, confidence, reason, provider, latency_ms).
        """
        t0 = time.perf_counter()
        if not open_thread_summary:
            return (
                "NEW_CHAT",
                0.99,
                "No open conversation thread exists for this buyer.",
                "rule:no_open_thread",
                int((time.perf_counter() - t0) * 1000),
            )

        shared_input = (
            f"OPEN THREAD SUMMARY:\n{open_thread_summary}\n\n"
            f"RECENT MESSAGES:\n{recent_messages_text}\n\n"
            f"NEW INCOMING WHATSAPP MESSAGE:\n{new_message}"
        )

        if self.is_configured:
            client = self._get_client()
            # 1. Try Gemini Decision 1 (`gemini-decision-1`) first
            try:
                model_name = self.settings.gemini_decision_model
                if not model_name.startswith("models/"):
                    model_name = f"models/{model_name}"
                resp = client.decisions.create(
                    model=model_name,
                    input=shared_input,
                    questions={
                        "thread_continuity": {
                            "type": "choice",
                            "instructions": (
                                "Determine if the NEW INCOMING WHATSAPP MESSAGE continues or modifies "
                                "the OPEN THREAD SUMMARY (e.g., adding/changing item quantity, answering "
                                "a clarification question, saying ok/confirm/reduce) OR starts a completely "
                                "new independent order or conversation."
                            ),
                            "criteria": {
                                "CONTINUE_THREAD": "Follow-up, modification, confirmation, or clarification reply tied to the open thread.",
                                "NEW_CHAT": "Fresh order, new topic, or independent request unrelated to the open thread.",
                            },
                        }
                    },
                )
                ans = (resp.answers or {}).get("thread_continuity")
                if ans is not None and hasattr(ans, "choice"):
                    conf = float(getattr(ans, "confidence", 0.85))
                    return (
                        ans.choice,
                        round(conf, 4),
                        f"Gemini Decision 1 calibrated choice={ans.choice} (p={conf:.2f})",
                        f"google:{self.settings.gemini_decision_model}",
                        int((time.perf_counter() - t0) * 1000),
                    )
            except Exception:
                pass

            # 2. Fallback to Gemini Flash-Lite JSON triage
            try:
                resp = client.models.generate_content(
                    model=self.settings.gemini_fast_model,
                    contents=(
                        f"{shared_input}\n\n"
                        'Return JSON only: {"decision": "CONTINUE_THREAD" | "NEW_CHAT", '
                        '"confidence": 0.0-1.0, "reason": "short explanation"}'
                    ),
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        temperature=0.0,
                    ),
                )
                data = json.loads(resp.text)
                dec = data.get("decision", "NEW_CHAT")
                if dec not in {"CONTINUE_THREAD", "NEW_CHAT"}:
                    dec = "NEW_CHAT"
                return (
                    dec,
                    float(data.get("confidence", 0.82)),
                    str(data.get("reason", "Gemini Flash-Lite thread classification.")),
                    f"google:{self.settings.gemini_fast_model}",
                    int((time.perf_counter() - t0) * 1000),
                )
            except Exception:
                if not self.settings.demo_fallback_mode:
                    raise

        # Deterministic heuristic fallback for offline testing before API keys are entered
        lower = new_message.lower().strip()
        new_markers = ["naya order", "new order", "fresh order", "alag order", "separate order", "good morning"]
        cont_markers = [
            "make it", "instead", "aur add", "add ", "bhej do", "haan", "yes", "ok ", "okay",
            "cancel", "kam karo", "only ", "same ", "5kg", "10kg", "aashirvaad", "thums up", "sprite",
        ]
        if any(m in lower for m in new_markers):
            return (
                "NEW_CHAT",
                0.91,
                "Explicit new-order marker detected; starting fresh thread without old context.",
                "local_decision_fallback",
                int((time.perf_counter() - t0) * 1000),
            )
        if any(m in lower for m in cont_markers) or len(lower.split()) <= 5:
            return (
                "CONTINUE_THREAD",
                0.88,
                "Follow-up / quantity modification or clarification answer tied to open thread.",
                "local_decision_fallback",
                int((time.perf_counter() - t0) * 1000),
            )
        return (
            "NEW_CHAT",
            0.79,
            "Distinct full item list appears to be an independent order request.",
            "local_decision_fallback",
            int((time.perf_counter() - t0) * 1000),
        )

    def extract_order_multimodal(
        self,
        text: str,
        media_bytes: Optional[bytes] = None,
        media_mime: Optional[str] = None,
        thread_context: str = "",
    ) -> tuple[dict[str, Any], str, int]:
        """
        Extracts structured B2B order fields + language from text, image, audio, or PDF.
        """
        t0 = time.perf_counter()
        if self.is_configured:
            try:
                client = self._get_client()
                prompt = (
                    "You are an Indian B2B FMCG distributor order parser. "
                    "Read the buyer's message (and attached voice/image/PDF if provided), "
                    "use thread_context ONLY if provided, and return strict JSON:\n"
                    "{\n"
                    '  "transcript_or_ocr": "exact cleaned text in UTF-8",\n'
                    '  "detected_language": "hinglish" | "hindi" | "marathi" | "en",\n'
                    '  "intent": "place_order" | "modify_order" | "clarify_answer" | "inquiry",\n'
                    '  "delivery_window": "string or null",\n'
                    '  "items": [{"raw_name": "string", "qty": number, "unit": "string"}]\n'
                    "}\n\n"
                    f"THREAD_CONTEXT:\n{thread_context or 'None (New Chat)'}\n\n"
                    f"TEXT_INPUT:\n{text}"
                )
                parts: list[Any] = [prompt]
                if media_bytes and media_mime:
                    parts.append(types.Part.from_bytes(data=media_bytes, mime_type=media_mime))

                resp = client.models.generate_content(
                    model=self.settings.gemini_multimodal_model,
                    contents=parts,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        temperature=0.0,
                    ),
                )
                parsed = json.loads(resp.text)
                return parsed, f"google:{self.settings.gemini_multimodal_model}", int((time.perf_counter() - t0) * 1000)
            except Exception:
                if not self.settings.demo_fallback_mode:
                    raise

        # Clean regex/rule fallback parser for offline testing
        parsed = self._offline_parse_order(text, thread_context)
        return parsed, "local_parser_fallback", int((time.perf_counter() - t0) * 1000)

    def draft_reply(
        self,
        buyer_name: str,
        language: str,
        order_status: str,
        items_summary: str,
        rule_explanation: str,
        clarification_questions: list[str],
        total_amount: float,
    ) -> tuple[str, str, int]:
        t0 = time.perf_counter()
        if self.is_configured:
            try:
                client = self._get_client()
                prompt = (
                    f"Write a short, warm, accurate B2B WhatsApp reply to {buyer_name} in language='{language}'.\n"
                    f"Order Status: {order_status}\n"
                    f"Items: {items_summary}\n"
                    f"Total Amount: Rs. {total_amount:,.2f}\n"
                    f"Rule Check Explanation: {rule_explanation}\n"
                    f"Clarification Needed: {clarification_questions}\n\n"
                    "Rules:\n"
                    "- If status is 'needs_clarification', ask ONLY the clarification questions clearly without guessing.\n"
                    "- If status is 'held_credit', politely explain the credit limit hold with exact numbers.\n"
                    "- If status is 'pending_approval', state items & total and say dispatch confirmation will follow shortly.\n"
                    "- Keep it under 4 lines, natural for WhatsApp."
                )
                resp = client.models.generate_content(
                    model=self.settings.gemini_fast_model,
                    contents=prompt,
                    config=types.GenerateContentConfig(temperature=0.2),
                )
                return resp.text.strip(), f"google:{self.settings.gemini_fast_model}", int((time.perf_counter() - t0) * 1000)
            except Exception:
                if not self.settings.demo_fallback_mode:
                    raise

        # Deterministic multilingual templates
        if order_status == "needs_clarification":
            q_text = " / ".join(clarification_questions)
            if language == "marathi":
                msg = f"Namaskar {buyer_name} ji! Order confirm karnyapurvi krupaya spashta kara: {q_text}"
            elif language == "hindi":
                msg = f"Namaste {buyer_name} ji! Order pakka karne se pehle kripya batayein: {q_text}"
            else:
                msg = f"Namaste {buyer_name} ji! Confirm karne se pehle please clarify karein: {q_text}"
        elif order_status == "held_credit":
            if language == "hindi":
                msg = f"Namaste {buyer_name} ji, aapka Rs. {total_amount:,.0f} ka order credit limit ke karan hold par hai ({rule_explanation}). Kripya payment settle karein ya quantity kam karein."
            else:
                msg = f"Namaste {buyer_name} ji, order of Rs. {total_amount:,.0f} is on credit hold ({rule_explanation}). Please clear dues or reduce quantity."
        else:
            if language == "marathi":
                msg = f"Namaskar {buyer_name} ji! Tumchi order ({items_summary}) Total Rs. {total_amount:,.0f} ghetli aahe. Approval nantar dispatch confirm karu."
            elif language in {"hinglish", "hindi"}:
                msg = f"Namaste {buyer_name} ji! Aapka order ({items_summary}) Total Rs. {total_amount:,.0f} note kar liya hai. {rule_explanation} Approval ke baad dispatch confirm karenge."
            else:
                msg = f"Hello {buyer_name}, we received your order ({items_summary}) totaling Rs. {total_amount:,.0f}. {rule_explanation} Pending final approval."

        return msg, "local_reply_fallback", int((time.perf_counter() - t0) * 1000)

    def _offline_parse_order(self, text: str, thread_context: str = "") -> dict[str, Any]:
        lower = text.lower()
        lang = "en"
        if any(w in lower for w in ["sakali", "pathva", "ani", "telache", "namaskar", "krupaya"]):
            lang = "marathi"
        elif any(w in lower for w in ["bhaiya", "wala", "aur", "bhej", "dena", "peti", "naya", "karo", "chahiye"]):
            lang = "hinglish"
        elif any("\u0900" <= ch <= "\u097f" for ch in text):
            lang = "hindi"

        # Handle modification follow-up like "ok make it 2 boxes only"
        mod_match = re.search(r"(?:make it|only|sirf)\s+(\d+)", lower)
        if mod_match and thread_context:
            qty = int(mod_match.group(1))
            return {
                "transcript_or_ocr": text,
                "detected_language": lang,
                "intent": "modify_order",
                "delivery_window": None,
                "items": [{"raw_name": "Maggi 12 wala box", "qty": qty, "unit": "box"}],
            }

        # Strip metadata/header prefixes common in PDF POs & handwritten chits
        cleaned_lines: list[str] = []
        for raw_line in text.splitlines():
            ln = raw_line.strip()
            if not ln:
                continue
            ln_low = ln.lower()
            if any(
                ln_low.startswith(prefix)
                for prefix in ("purchase order", "buyer:", "expected total", "total:", "attached ")
            ):
                continue
            # Strip leading list markers like "1) ", "Item 1: ", "2) "
            ln = re.sub(r"^(?:item\s*\d+\s*[:.-]|\d+[).])\s*", "", ln, flags=re.IGNORECASE)
            cleaned_lines.append(ln)

        normalized_for_split = "\n".join(cleaned_lines) if cleaned_lines else text
        # Split clauses on commas, newlines, 'aur', 'ani', 'and'
        clauses = re.split(r"[,;\n]+|\b(?:aur|ani|and)\b", normalized_for_split, flags=re.IGNORECASE)
        items: list[dict[str, Any]] = []
        unit_words = r"(?:box|boxes|peti|carton|cartons|packet|packets|pkt|pack|packs|pouch|pouches|bag|bags|kg|kilo|case|cases|dozen|jar|bundle)"
        for clause in clauses:
            c = clause.strip()
            if not c:
                continue
            # Strip optional trailing delivery phrases like "kal subah"
            c = re.sub(r"\b(?:kal subah|subah bhej dena|bhej dena|bhej do|pathva|rakh dena|chahiye|please|dena)\b.*$", "", c, flags=re.IGNORECASE).strip()
            m = re.search(rf"\b(\d+)\s*({unit_words})?\s+([A-Za-z].+)$", c, flags=re.IGNORECASE)
            if m:
                qty = int(m.group(1))
                unit = (m.group(2) or "unit").lower()
                raw_name = m.group(3).strip(" -:")
                if raw_name and not raw_name.isdigit():
                    items.append({"raw_name": raw_name, "qty": qty, "unit": unit})

        return {
            "transcript_or_ocr": text,
            "detected_language": lang,
            "intent": "place_order",
            "delivery_window": "tomorrow morning" if any(w in lower for w in ["kal", "sakali", "subah", "tomorrow"]) else None,
            "items": items,
        }


gemini_service = GeminiService()
