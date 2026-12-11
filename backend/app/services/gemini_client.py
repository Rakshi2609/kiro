import ast
import json
import re
import time
from typing import Any, Optional
from google import genai
from google.genai import types

from app.core.config import get_settings


def _parse_json_response(raw_text: Optional[str]) -> Any:
    """Safely parse JSON from LLM output, stripping optional markdown fences."""
    if not raw_text:
        raise ValueError("Empty response text")
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return json.loads(cleaned)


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
            self._client = genai.Client(
                api_key=self.settings.gemini_api_key,
                http_options=types.HttpOptions(
                    timeout=15000,
                    retry_options=types.HttpRetryOptions(attempts=1),
                ),
            )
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
                    api_version="v1alpha",
                    timeout=12.0,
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
                data = _parse_json_response(resp.text)
                if not isinstance(data, dict):
                    data = {}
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
                    "}\n"
                    "Rule: Keep pack size, weight, volume, and container descriptors INSIDE raw_name "
                    '(e.g., "100 Maggi 48 peti aur 50 Fortune 5L jar" -> '
                    'items=[{"raw_name": "Maggi 48 peti", "qty": 100, "unit": "peti"}, '
                    '{"raw_name": "Fortune 5L jar", "qty": 50, "unit": "jar"}]).\n'
                    "Rule 2: If TEXT_INPUT is in Hindi/Urdu/regional script, transliterate or translate raw_name "
                    "to clean Roman/English product words (e.g., 'chawal', 'maggi', 'atta').\n"
                    "Rule 3: If THREAD_CONTEXT has active order items and TEXT_INPUT is a follow-up without new items "
                    "(e.g., 'English', 'ok', 'yes', 'same'), carry forward the active items from THREAD_CONTEXT.\n\n"
                    f"THREAD_CONTEXT:\n{thread_context or 'None (New Chat)'}\n\n"
                    f"TEXT_INPUT:\n{text}"
                )
                parts: list[Any] = [prompt]
                if media_bytes and media_mime:
                    parts.append(types.Part.from_bytes(data=media_bytes, mime_type=media_mime))

                used_model = self.settings.gemini_multimodal_model
                resp = client.models.generate_content(
                    model=used_model,
                    contents=parts,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        temperature=0.0,
                    ),
                )
                parsed = _parse_json_response(resp.text)
                if not isinstance(parsed, dict):
                    parsed = {"items": parsed if isinstance(parsed, list) else []}
                if media_bytes and not parsed.get("items") and used_model != "gemini-2.5-pro":
                    try:
                        pro_resp = client.models.generate_content(
                            model="gemini-2.5-pro",
                            contents=parts,
                            config=types.GenerateContentConfig(
                                response_mime_type="application/json",
                                temperature=0.0,
                            ),
                        )
                        pro_parsed = _parse_json_response(pro_resp.text)
                        if isinstance(pro_parsed, dict) and pro_parsed.get("items"):
                            parsed = pro_parsed
                            used_model = "gemini-2.5-pro"
                    except Exception:
                        pass
                return parsed, f"google:{used_model}", int((time.perf_counter() - t0) * 1000)
            except Exception:
                pass

        # SIE Qwen LLM fallback when Gemini hits quota/429 or is unavailable
        if text.strip():
            try:
                from app.services.sie_client import sie_service
                sie_prompt = (
                    "You are an Indian B2B FMCG distributor order parser. "
                    "Parse this message and return strict JSON only:\n"
                    '{"transcript_or_ocr": "exact text", "detected_language": "hinglish|hindi|marathi|en", '
                    '"intent": "place_order|modify_order|clarify_answer|inquiry", '
                    '"delivery_window": null, "items": [{"raw_name": "string", "qty": number, "unit": "string"}]}\n'
                    "Keep pack size, weight, volume, and container descriptors INSIDE raw_name "
                    '(e.g., "100 Maggi 48 peti aur 50 Fortune 5L jar" -> '
                    'raw_name="Maggi 48 peti" & raw_name="Fortune 5L jar"). '
                    "Transliterate Hindi/Urdu script raw_name to Roman/English words, and carry forward active items "
                    "from THREAD_CONTEXT if TEXT is a short follow-up like 'English' or 'ok'.\n\n"
                    f"THREAD_CONTEXT: {thread_context or 'None'}\nTEXT: {text}"
                )
                sie_raw, sie_prov = sie_service.chat_text(sie_prompt, max_tokens=300, json_mode=True)
                if sie_raw:
                    parsed = _parse_json_response(sie_raw)
                    if isinstance(parsed, dict) and parsed.get("items") is not None:
                        return parsed, sie_prov, int((time.perf_counter() - t0) * 1000)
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
        raw_lang = (language or "en").strip().lower()
        effective_lang = "hinglish" if raw_lang in {"hindi", "urdu", "hi", "ur", "hinglish"} else raw_lang
        lang_instruction = (
            "clear English"
            if effective_lang == "en"
            else (
                "bilingual English + Hinglish (Roman script ONLY — NEVER use Devanagari or Urdu/Arabic script)"
                if effective_lang == "hinglish"
                else f"bilingual English + {effective_lang}"
            )
        )
        if self.is_configured:
            try:
                client = self._get_client()
                prompt = (
                    f"Write a short, warm, accurate B2B WhatsApp reply to {buyer_name} in {lang_instruction}.\n"
                    f"Order Status: {order_status}\n"
                    f"Items: {items_summary}\n"
                    f"Total Amount: Rs. {total_amount:,.2f}\n"
                    f"Rule Check Explanation: {rule_explanation}\n"
                    f"Clarification Needed: {clarification_questions}\n\n"
                    "Rules:\n"
                    "- ALWAYS include clear English alongside the buyer's language (if Hindi/Urdu, write it as Hinglish in Roman script, NEVER Devanagari/Urdu script).\n"
                    "- If status is 'needs_clarification', ask ONLY the clarification questions clearly (include the option prices if provided) without guessing.\n"
                    "- If status is 'held_credit', politely explain the credit limit hold with exact rupee amounts.\n"
                    "- If status is 'pending_approval', list each item with its unit price and line total, state the Grand Total (Rs.), and say distributor approval/dispatch confirmation will follow shortly.\n"
                    "- NEVER tell the buyer that any item is out of stock or disclose internal warehouse stock counts.\n"
                    "- Keep it under 7 lines, crisp and natural for WhatsApp."
                )
                resp = client.models.generate_content(
                    model=self.settings.gemini_fast_model,
                    contents=prompt,
                    config=types.GenerateContentConfig(temperature=0.2),
                )
                reply_txt = (resp.text or "").strip()
                if not reply_txt:
                    raise ValueError("Empty reply from Gemini")
                return reply_txt, f"google:{self.settings.gemini_fast_model}", int((time.perf_counter() - t0) * 1000)
            except Exception:
                pass

        # SIE Qwen fallback for multilingual price-quoted replies when Gemini hits 429
        try:
            from app.services.sie_client import sie_service
            sie_prompt = (
                f"Write a short, warm, accurate B2B WhatsApp reply to {buyer_name} in {lang_instruction}.\n"
                f"Order Status: {order_status}\nItems: {items_summary}\nTotal: Rs. {total_amount:,.2f}\n"
                f"Rule Note: {rule_explanation}\nClarifications: {clarification_questions}\n"
                "Rules: Always include English + buyer's language (Hinglish in Roman script for Hindi/Urdu, never Devanagari/Urdu script). Include unit prices & line totals if pending_approval, never disclose warehouse stock counts, max 6 lines."
            )
            sie_reply, sie_prov = sie_service.chat_text(sie_prompt, max_tokens=220, json_mode=False)
            if sie_reply:
                return sie_reply, sie_prov, int((time.perf_counter() - t0) * 1000)
        except Exception:
            if not self.settings.demo_fallback_mode:
                raise

        # Deterministic multilingual templates (always English + buyer's language in Roman/script)
        if order_status == "needs_clarification":
            q_text = " / ".join(clarification_questions)
            if effective_lang == "marathi":
                msg = (
                    f"Hello {buyer_name}, please clarify before we confirm your order: {q_text}\n"
                    f"(Namaskar {buyer_name} ji! Order confirm karnyapurvi krupaya spashta kara: {q_text})"
                )
            elif effective_lang == "hinglish":
                msg = (
                    f"Hello {buyer_name}, please clarify before we confirm your order: {q_text}\n"
                    f"(Namaste {buyer_name} ji! Confirm karne se pehle please clarify karein: {q_text})"
                )
            else:
                msg = f"Hello {buyer_name}, please clarify before we confirm your order: {q_text}"
        elif order_status == "held_credit":
            if effective_lang == "hinglish":
                msg = (
                    f"Hello {buyer_name}, your order of Rs. {total_amount:,.0f} is on credit hold ({rule_explanation}). Please clear dues or reduce quantity.\n"
                    f"(Namaste {buyer_name} ji, aapka Rs. {total_amount:,.0f} ka order credit limit ke karan hold par hai — kripya payment settle karein ya quantity kam karein.)"
                )
            else:
                msg = f"Hello {buyer_name}, your order of Rs. {total_amount:,.0f} is on credit hold ({rule_explanation}). Please clear dues or reduce quantity."
        else:
            if effective_lang == "marathi":
                msg = (
                    f"Hello {buyer_name}, we received your order ({items_summary}) totaling Rs. {total_amount:,.0f}. Pending final approval.\n"
                    f"(Namaskar {buyer_name} ji! Tumchi order Total Rs. {total_amount:,.0f} ghetli aahe. Approval nantar dispatch confirm karu.)"
                )
            elif effective_lang == "hinglish":
                msg = (
                    f"Hello {buyer_name}, we received your order ({items_summary}) totaling Rs. {total_amount:,.0f}. {rule_explanation} Pending final approval.\n"
                    f"(Namaste {buyer_name} ji! Aapka order Total Rs. {total_amount:,.0f} note kar liya hai. Approval ke baad dispatch confirm karenge.)"
                )
            else:
                msg = f"Hello {buyer_name}, we received your order ({items_summary}) totaling Rs. {total_amount:,.0f}. {rule_explanation} Pending final approval."

        return msg, "local_reply_fallback", int((time.perf_counter() - t0) * 1000)

    def summarize_daily_desk(self, summary: dict[str, Any]) -> tuple[str, str]:
        """Generates a concise end-of-day distributor summary digest."""
        metrics = summary.get("metrics", {})
        breakdowns = summary.get("breakdowns", {})
        alerts = summary.get("alerts", {})
        top_skus = summary.get("top_skus", [])
        date_str = summary.get("date", "Today")
        scope_label = "All Desk Activity" if summary.get("scope") == "all" else f"Daily Summary ({date_str})"

        if self.is_configured:
            try:
                client = self._get_client()
                compact = {
                    "scope": scope_label,
                    "metrics": metrics,
                    "by_format": breakdowns.get("by_format", {}),
                    "by_language": breakdowns.get("by_language", {}),
                    "top_skus": top_skus[:5],
                    "credit_holds": len(alerts.get("credit_holds", [])),
                    "pending_approvals": len(alerts.get("pending_approvals", [])),
                    "low_stock_skus": [s.get("sku_code") for s in alerts.get("low_stock_skus", [])],
                }
                resp = client.models.generate_content(
                    model=self.settings.gemini_fast_model,
                    contents=(
                        "Write a crisp 4-6 line Indian B2B FMCG distributor EOD executive summary "
                        "based strictly on these numbers. Use Rs. for rupees and bullet points.\n\n"
                        f"{json.dumps(compact, ensure_ascii=False)}"
                    ),
                    config=types.GenerateContentConfig(temperature=0.1),
                )
                txt = (resp.text or "").strip()
                if txt:
                    return txt, f"google:{self.settings.gemini_fast_model}"
            except Exception:
                if not self.settings.demo_fallback_mode:
                    raise

        fmt_parts = [f"{k}:{v}" for k, v in breakdowns.get("by_format", {}).items()]
        lang_parts = [f"{k}:{v}" for k, v in breakdowns.get("by_language", {}).items()]
        top_sku_str = (
            ", ".join(f"{s['sku_code']} ({s['requested_qty']} {s['unit']})" for s in top_skus[:3])
            or "None yet"
        )
        lines = [
            f"Kiro OrderDesk — {scope_label}",
            (
                f"• Inbound: {metrics.get('inbound_messages', 0)} messages from "
                f"{metrics.get('unique_buyers', 0)} buyers"
                + (f" [{', '.join(fmt_parts)}]" if fmt_parts else "")
                + (f" | Languages: {', '.join(lang_parts)}" if lang_parts else "")
            ),
            (
                f"• Orders: {metrics.get('total_orders', 0)} active totaling "
                f"Rs. {metrics.get('total_order_value', 0):,.0f} "
                f"(Approved: {metrics.get('approved_count', 0)} / Rs. {metrics.get('approved_value', 0):,.0f}, "
                f"Pending Approval: {metrics.get('pending_approval_count', 0)} / Rs. {metrics.get('pending_approval_value', 0):,.0f})"
            ),
            (
                f"• Holds & Clarifications: {metrics.get('held_credit_count', 0)} credit holds "
                f"(Rs. {metrics.get('held_credit_value', 0):,.0f}), "
                f"{metrics.get('clarification_count', 0)} clarification threads"
            ),
            f"• Top SKUs: {top_sku_str}",
            (
                f"• Stock & Credit Watch: {len(alerts.get('low_stock_skus', []))} low-stock SKUs, "
                f"{len(alerts.get('high_credit_buyers', []))} buyers near credit limit"
            ),
        ]
        return "\n".join(lines), "local_digest_fallback"

    def extract_purchase_bill_multimodal(
        self,
        text: str,
        media_bytes: Optional[bytes] = None,
        media_mime: Optional[str] = None,
    ) -> tuple[dict[str, Any], str, int]:
        """Extracts supplier metadata, line items, and purchase costs from an uploaded supplier bill."""
        t0 = time.perf_counter()
        if self.is_configured:
            try:
                client = self._get_client()
                prompt = (
                    "You are an Indian B2B FMCG distributor purchase-bill analyzer. "
                    "Read this supplier invoice/bill (text, photo, or PDF) and return strict JSON:\n"
                    "{\n"
                    '  "supplier_name": "string or null",\n'
                    '  "bill_number": "string or null",\n'
                    '  "bill_date": "YYYY-MM-DD or null",\n'
                    '  "raw_text": "clean summary of bill text",\n'
                    '  "items": [{"raw_name": "string", "qty": number, "unit": "string", "unit_cost": number_or_null, "line_cost": number_or_null, "sell_price": number_or_null}]\n'
                    "}\n\n"
                    f"BILL_TEXT:\n{text}"
                )
                parts: list[Any] = [prompt]
                if media_bytes and media_mime:
                    parts.append(types.Part.from_bytes(data=media_bytes, mime_type=media_mime))
                used_model = self.settings.gemini_multimodal_model
                resp = client.models.generate_content(
                    model=used_model,
                    contents=parts,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        temperature=0.0,
                    ),
                )
                parsed = _parse_json_response(resp.text)
                if not isinstance(parsed, dict):
                    parsed = {"items": parsed if isinstance(parsed, list) else []}
                if media_bytes and not parsed.get("items") and used_model != "gemini-2.5-pro":
                    try:
                        pro_resp = client.models.generate_content(
                            model="gemini-2.5-pro",
                            contents=parts,
                            config=types.GenerateContentConfig(
                                response_mime_type="application/json",
                                temperature=0.0,
                            ),
                        )
                        pro_parsed = _parse_json_response(pro_resp.text)
                        if isinstance(pro_parsed, dict) and pro_parsed.get("items"):
                            parsed = pro_parsed
                            used_model = "gemini-2.5-pro"
                    except Exception:
                        pass
                return parsed, f"google:{used_model}", int((time.perf_counter() - t0) * 1000)
            except Exception:
                if not self.settings.demo_fallback_mode:
                    raise

        parsed = self._offline_parse_purchase_bill(text)
        return parsed, "local_bill_parser_fallback", int((time.perf_counter() - t0) * 1000)

    def _offline_parse_purchase_bill(self, text: str) -> dict[str, Any]:
        supplier_name = None
        bill_number = None
        bill_date = None
        items: list[dict[str, Any]] = []

        unit_words = r"(?:box|boxes|peti|carton|cartons|packet|packets|pkt|pack|packs|pouch|pouches|bag|bags|kg|kilo|g|gm|l|ltr|liter|liters|ml|bottle|bottles|case|cases|dozen|jar|bundle|pc|pcs|piece|pieces)"
        for raw_line in text.splitlines():
            ln = raw_line.strip()
            if not ln:
                continue
            low = ln.lower()
            if low.startswith("supplier:") or low.startswith("vendor:") or low.startswith("from:"):
                supplier_name = ln.split(":", 1)[1].strip()
                continue
            if low.startswith("bill") or low.startswith("invoice") or low.startswith("inv"):
                m_inv = re.search(r"(?:bill|invoice|inv)\s*(?:no\.?|#|number)?\s*[:#-]?\s*([A-Z0-9/-]+)", ln, re.IGNORECASE)
                if m_inv and not re.search(rf"\b\d+\s*{unit_words}\b", low):
                    bill_number = m_inv.group(1).strip()
                    continue
            if low.startswith("date:"):
                bill_date = ln.split(":", 1)[1].strip()
                continue
            if any(low.startswith(p) for p in ("total", "grand total", "subtotal", "gst", "tax")):
                continue

            # Split multi-item single-line bills on comma / semicolon / 'and' / 'aur'
            sub_clauses = re.split(r"[,;]+|\b(?:and|aur)\b", ln, flags=re.IGNORECASE)
            for clause in sub_clauses:
                c = re.sub(r"^(?:item\s*\d+\s*[:.-]|\d+[).])\s*", "", clause.strip(), flags=re.IGNORECASE)
                if not c:
                    continue
                unit_cost = None
                line_cost = None

                # Extract optional "@ 140" or "Rs. 140" or "₹140" at end
                price_m = re.search(r"(?:@|rate|rs\.?|inr|₹)\s*([0-9]+(?:\.[0-9]+)?)\s*$", c, flags=re.IGNORECASE)
                if price_m:
                    unit_cost = float(price_m.group(1))
                    c = c[: price_m.start()].strip(" -:@")

                # Extract optional "total 1400" / "= 1400"
                tot_m = re.search(r"(?:=|total)\s*(?:rs\.?|₹)?\s*([0-9]+(?:\.[0-9]+)?)\s*$", c, flags=re.IGNORECASE)
                if tot_m and unit_cost is None:
                    line_cost = float(tot_m.group(1))
                    c = c[: tot_m.start()].strip(" -=")

                c = re.sub(r"\b(?:bought|purchased|received|of)\b", " ", c, flags=re.IGNORECASE)
                c = re.sub(r"\s+", " ", c).strip()
                m = re.search(rf"\b(\d+)\s*({unit_words})?\s+([A-Za-z].+)$", c, flags=re.IGNORECASE)
                if m:
                    qty = int(m.group(1))
                    unit = (m.group(2) or "unit").lower()
                    raw_name = m.group(3).strip(" -:")
                    if raw_name and not raw_name.isdigit():
                        if unit_cost is None and line_cost is not None and qty > 0:
                            unit_cost = round(line_cost / qty, 2)
                        elif unit_cost is not None and line_cost is None:
                            line_cost = round(unit_cost * qty, 2)
                        items.append(
                            {
                                "raw_name": raw_name,
                                "qty": qty,
                                "unit": unit,
                                "unit_cost": unit_cost,
                                "line_cost": line_cost,
                            }
                        )

        return {
            "supplier_name": supplier_name,
            "bill_number": bill_number,
            "bill_date": bill_date,
            "raw_text": text,
            "items": items,
        }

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
            inferred_name = "Maggi 12 wala box"
            inferred_unit = "box"
            items_marker = "items="
            if items_marker in thread_context:
                raw_slice = thread_context.split(items_marker, 1)[1].split("\n", 1)[0].strip()
                try:
                    ctx_items = ast.literal_eval(raw_slice)
                    if isinstance(ctx_items, list) and ctx_items:
                        first = ctx_items[0] if isinstance(ctx_items[0], dict) else {}
                        inferred_name = str(first.get("raw_name") or first.get("name") or inferred_name)
                        inferred_unit = str(first.get("unit") or inferred_unit)
                except Exception:
                    pass
            return {
                "transcript_or_ocr": text,
                "detected_language": lang,
                "intent": "modify_order",
                "delivery_window": None,
                "items": [{"raw_name": inferred_name, "qty": qty, "unit": inferred_unit}],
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

        word_nums = {
            "one": "1", "ek": "1", "two": "2", "do": "2", "three": "3", "teen": "3",
            "four": "4", "char": "4", "five": "5", "paanch": "5", "panch": "5",
            "six": "6", "chhe": "6", "seven": "7", "saat": "7", "eight": "8", "aath": "8",
            "nine": "9", "nau": "9", "ten": "10", "das": "10", "twelve": "12",
            "dozen": "12", "fifteen": "15", "twenty": "20", "bees": "20",
        }
        num_pattern = re.compile(r"\b(" + "|".join(word_nums.keys()) + r")\b", flags=re.IGNORECASE)

        normalized_for_split = "\n".join(cleaned_lines) if cleaned_lines else text
        # Split clauses on commas, newlines, 'aur', 'ani', 'and'
        clauses = re.split(r"[,;\n]+|\b(?:aur|ani|and)\b", normalized_for_split, flags=re.IGNORECASE)
        items: list[dict[str, Any]] = []
        unit_words = r"(?:box|boxes|peti|carton|cartons|packet|packets|pkt|pack|packs|pouch|pouches|bag|bags|kg|kilo|g|gm|l|ltr|liter|liters|ml|bottle|bottles|case|cases|dozen|jar|bundle|pc|pcs|piece|pieces)"
        for clause in clauses:
            c = clause.strip().rstrip(".")
            if not c:
                continue
            # Strip optional trailing delivery/request phrases before numeric-word expansion
            # so Hindi verbs ("do", "dena", "bhej") are not rewritten to digits.
            # Order matters: more specific phrases first, then generic ones.
            c = re.sub(
                r"\b(?:kal subah|subah bhej dena|bhej dena|bhej do|kar do|rakh do|de do|rakh dena|pathva|chahiye|please|dena)\b.*$",
                "",
                c,
                flags=re.IGNORECASE,
            ).strip()
            # Convert spoken number words ("two Maggi packets", "do peti") to digits
            c = num_pattern.sub(lambda match: word_nums[match.group(1).lower()], c)
            m = re.search(rf"\b(\d+)\s*({unit_words})?\s+([A-Za-z].+)$", c, flags=re.IGNORECASE)
            if m:
                qty = int(m.group(1))
                unit = (m.group(2) or "").lower()
                raw_name = m.group(3).strip(" -:")
                if not unit:
                    trail_u = re.search(rf"\s+({unit_words})$", raw_name, flags=re.IGNORECASE)
                    if trail_u:
                        unit = trail_u.group(1).lower()
                        raw_name = raw_name[: trail_u.start()].strip(" -:")
                    else:
                        unit = "unit"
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
