import re
from difflib import SequenceMatcher
from typing import Any, Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import SkuCatalog
from app.db.vectors import cosine_similarity
from app.services.sie_client import sie_service


CONFIDENCE_THRESHOLD = 0.58
UNMATCHED_THRESHOLD = 0.25
AMBIGUITY_MARGIN = 0.06


def _collapse_repeats(token: str) -> str:
    return re.sub(r"(.)\1+", r"\1", token)


def _normalize_text(text: str) -> str:
    return re.sub(r"[^a-z0-9\u0900-\u097f]+", " ", text.lower()).strip()


def _fuzzy_token_score(q_tokens: list[str], target_blob: str) -> float:
    if not q_tokens:
        return 0.0
    target_tokens = _normalize_text(target_blob).split()
    if not target_tokens:
        return 0.0
    total = 0.0
    for qw in q_tokens:
        qc = _collapse_repeats(qw)
        best = 0.0
        for tw in target_tokens:
            if qw == tw or qc == _collapse_repeats(tw):
                best = 1.0
                break
            if len(qw) >= 3 and (qw in tw or tw in qw):
                best = max(best, 0.9)
                continue
            r1 = SequenceMatcher(None, qw, tw).ratio()
            r2 = SequenceMatcher(None, qc, _collapse_repeats(tw)).ratio()
            best = max(best, r1, r2)
        if best >= 0.74:
            total += best
    return min(1.0, total / len(q_tokens))


async def match_sku_item(
    db: AsyncSession,
    raw_name: str,
    qty: int,
    unit: str,
    owner_user_id: Optional[str] = None,
) -> dict[str, Any]:
    """
    Matches a messy Hindi/Marathi/Hinglish SKU phrase to the distributor catalog:
      1. SIE embeddings + pgvector/cosine top-6 retrieval
      2. SIE cross-encoder reranking (`score`)
      3. Confidence + top-2 margin check -> triggers clarification instead of guessing!
    """
    owner_col = SkuCatalog.owner_user_id
    stmt = select(SkuCatalog).where(owner_col.is_(None) if owner_user_id is None else (owner_col == owner_user_id))
    res = await db.execute(stmt)
    all_skus = res.scalars().all()
    if not all_skus:
        return {
            "status": "unmatched",
            "raw_name": raw_name,
            "qty": qty,
            "unit": unit,
            "confidence": 0.0,
            "clarification_question": f"Item '{raw_name}' catalog mein nahi mila — exact product name batayein?",
        }

    q_norm = _normalize_text(raw_name)
    q_words = [w for w in q_norm.split() if len(w) > 1]
    query_for_embed = (
        f"{qty} {unit} {raw_name}".strip()
        if unit and unit.lower() in {"kg", "g", "gm", "l", "ltr", "ml"} and str(qty) not in q_norm
        else raw_name
    )
    q_vec, embed_provider, _ = sie_service.encode_text(query_for_embed, is_query=True)

    pack_needle = f"{qty}{unit.lower()}" if unit and unit.lower() in {"kg", "g", "gm", "l", "ltr", "ml"} else ""

    # Step 1: Vector retrieval + fuzzy lexical alias recall
    scored_candidates: list[tuple[SkuCatalog, float]] = []
    for sku in all_skus:
        sim = cosine_similarity(q_vec, sku.embedding or [])
        alias_blob = f"{sku.name} {' '.join(sku.aliases or [])} {sku.category} {sku.pack_size}".lower()
        word_hits = sum(1 for w in q_words if w in alias_blob)
        fuzzy_ratio = _fuzzy_token_score(q_words, alias_blob)
        lex_boost = min(0.55, word_hits * 0.16 + fuzzy_ratio * 0.34)
        if pack_needle and pack_needle in (sku.pack_size or "").lower().replace(" ", ""):
            lex_boost += 0.08
        scored_candidates.append((sku, sim + lex_boost))

    scored_candidates.sort(key=lambda x: x[1], reverse=True)
    top_k = [c[0] for c in scored_candidates[:6]]

    # Step 2: SIE Reranker scoring
    candidate_texts = [
        f"{sku.sku_code} | {sku.name} | Pack: {sku.pack_size} | Aliases: {', '.join(sku.aliases or [])}"
        for sku in top_k
    ]
    reranked, rerank_provider, rerank_ms = sie_service.rerank(query_for_embed, candidate_texts)

    # Compute final calibrated score combining SIE rerank + alias/fuzzy specificity
    enriched: list[tuple[SkuCatalog, float]] = []
    for idx, r_score in reranked:
        sku = top_k[idx]
        sku_blob = f"{sku.name} {' '.join(sku.aliases or [])}".lower().replace("-", " ")
        alias_exact = any(
            q_norm == _normalize_text(a) or (q_norm and q_norm in _normalize_text(a))
            for a in (sku.aliases or [])
        )
        all_tokens_match = bool(q_words) and len(q_words) >= 2 and all(t in sku_blob for t in q_words)
        fuzzy_stage2 = _fuzzy_token_score(q_words, sku_blob)
        bonus = (
            0.14
            if alias_exact
            else (0.12 if all_tokens_match else (0.10 if fuzzy_stage2 >= 0.80 else 0.0))
        )
        if pack_needle and pack_needle in (sku.pack_size or "").lower().replace(" ", ""):
            bonus += 0.06
        final_conf = min(0.99, round(r_score * 0.84 + bonus + fuzzy_stage2 * 0.08, 4))
        enriched.append((sku, final_conf))

    enriched.sort(key=lambda x: x[1], reverse=True)
    if not enriched:
        return {
            "status": "unmatched",
            "raw_name": raw_name,
            "qty": qty,
            "unit": unit,
            "confidence": 0.0,
            "clarification_question": f"Item '{raw_name}' catalog mein nahi mila — exact product name batayein?",
        }
    best_sku, best_conf = enriched[0]
    second_sku, second_conf = enriched[1] if len(enriched) > 1 else (None, 0.0)

    # Detect genuine ambiguity (e.g. "atta"/"aanta" without brand, or "maggi" without 12/48 pack)
    vague_terms = {
        "atta", "aata", "aanta", "cold drink", "coldrink", "oil", "tel",
        "biscuit", "soap", "sabun", "maggi", "rice", "chawal", "tea", "chai",
    }
    is_vague_generic = q_norm in vague_terms or (
        len(q_words) == 1
        and any(
            SequenceMatcher(None, _collapse_repeats(q_words[0]), _collapse_repeats(v)).ratio() >= 0.80
            for v in vague_terms
        )
    ) or (
        # e.g. "maggi packets" where generic category + unit has no brand/pack discriminator
        len(q_words) <= 2
        and any(w in vague_terms for w in q_words)
        and second_sku is not None
        and best_sku.category == second_sku.category
        and not any(tok in (sku_part := best_sku.sku_code.lower()) for tok in q_words if tok.isdigit())
        and abs(best_conf - second_conf) < 0.14
    )
    is_vague_only = is_vague_generic or (
        second_sku is not None
        and best_sku.category == second_sku.category
        and (
            (abs(best_conf - second_conf) < AMBIGUITY_MARGIN and best_conf < 0.80)
            or (abs(best_conf - second_conf) < 0.03 and best_conf < 0.90)
        )
    )

    if best_conf < UNMATCHED_THRESHOLD:
        return {
            "status": "unmatched",
            "raw_name": raw_name,
            "qty": qty,
            "unit": unit,
            "confidence": best_conf,
            "candidates": [],
            "provider": f"{embed_provider}+{rerank_provider}",
            "latency_ms": rerank_ms,
            "clarification_question": (
                f"Item '{raw_name}' hamare catalog mein available nahi hai — "
                "please catalog mein se koi item batayein ya exact product name confirm karein."
            ),
        }

    if best_conf < CONFIDENCE_THRESHOLD or is_vague_only:
        options_str = " vs ".join(
            f"{s.name} (Rs.{s.unit_price:,.0f}/{s.unit})" for s, _ in enriched[:2]
        )
        return {
            "status": "ambiguous",
            "raw_name": raw_name,
            "qty": qty,
            "unit": unit,
            "confidence": best_conf,
            "candidates": [
                {
                    "sku_code": s.sku_code,
                    "name": s.name,
                    "unit": s.unit,
                    "unit_price": s.unit_price,
                    "confidence": c,
                }
                for s, c in enriched[:3]
            ],
            "provider": f"{embed_provider}+{rerank_provider}",
            "latency_ms": rerank_ms,
            "clarification_question": f"'{raw_name}' mein kaunsa chahiye: {options_str}?",
        }

    return {
        "status": "matched",
        "raw_name": raw_name,
        "sku_code": best_sku.sku_code,
        "name": best_sku.name,
        "pack_size": best_sku.pack_size,
        "qty": qty,
        "unit": best_sku.unit,
        "unit_price": best_sku.unit_price,
        "available_stock": best_sku.stock_qty,
        "confidence": best_conf,
        "provider": f"{embed_provider}+{rerank_provider}",
        "latency_ms": rerank_ms,
    }
