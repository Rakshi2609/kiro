from typing import Any
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import SkuCatalog
from app.db.vectors import cosine_similarity
from app.services.sie_client import sie_service


CONFIDENCE_THRESHOLD = 0.58
AMBIGUITY_MARGIN = 0.06


async def match_sku_item(
    db: AsyncSession,
    raw_name: str,
    qty: int,
    unit: str,
) -> dict[str, Any]:
    """
    Matches a messy Hindi/Marathi/Hinglish SKU phrase to the distributor catalog:
      1. SIE embeddings + pgvector/cosine top-6 retrieval
      2. SIE cross-encoder reranking (`score`)
      3. Confidence + top-2 margin check -> triggers clarification instead of guessing!
    """
    res = await db.execute(select(SkuCatalog))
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

    q_vec, embed_provider, _ = sie_service.encode_text(raw_name)

    # Step 1: Vector retrieval + lexical alias recall
    scored_candidates: list[tuple[SkuCatalog, float]] = []
    q_lower = raw_name.lower()
    for sku in all_skus:
        sim = cosine_similarity(q_vec, sku.embedding or [])
        alias_blob = f"{sku.name} {' '.join(sku.aliases or [])}".lower()
        q_words = [w for w in q_lower.split() if len(w) > 1]
        word_hits = sum(1 for w in q_words if w in alias_blob)
        lex_boost = min(0.35, word_hits * 0.14)
        scored_candidates.append((sku, sim + lex_boost))

    scored_candidates.sort(key=lambda x: x[1], reverse=True)
    top_k = [c[0] for c in scored_candidates[:6]]

    # Step 2: SIE Reranker scoring
    candidate_texts = [
        f"{sku.sku_code} | {sku.name} | Pack: {sku.pack_size} | Aliases: {', '.join(sku.aliases or [])}"
        for sku in top_k
    ]
    reranked, rerank_provider, rerank_ms = sie_service.rerank(raw_name, candidate_texts)

    # Compute final calibrated score combining SIE rerank + alias specificity
    enriched: list[tuple[SkuCatalog, float]] = []
    for idx, r_score in reranked:
        sku = top_k[idx]
        q_norm = q_lower.replace("-", " ").strip()
        alias_exact = any(
            q_norm == a.lower().replace("-", " ") or q_norm in a.lower().replace("-", " ")
            for a in (sku.aliases or [])
        )
        bonus = 0.14 if alias_exact else 0.0
        final_conf = min(0.99, round(r_score * 0.86 + bonus, 4))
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

    # Detect genuine ambiguity (e.g. "atta" without 5kg/10kg/brand, or "cold drink" without ThumsUp/Sprite)
    vague_terms = {
        "atta", "aata", "cold drink", "coldrink", "oil", "tel",
        "biscuit", "soap", "sabun", "maggi", "rice", "chawal", "tea", "chai",
    }
    is_vague_only = q_lower.strip() in vague_terms or (
        second_sku is not None
        and best_sku.category == second_sku.category
        and (
            (abs(best_conf - second_conf) < AMBIGUITY_MARGIN and best_conf < 0.80)
            or (abs(best_conf - second_conf) < 0.03 and best_conf < 0.90)
        )
    )

    if best_conf < CONFIDENCE_THRESHOLD or is_vague_only:
        options_str = " vs ".join(s.name for s, _ in enriched[:2])
        return {
            "status": "ambiguous",
            "raw_name": raw_name,
            "qty": qty,
            "unit": unit,
            "confidence": best_conf,
            "candidates": [
                {"sku_code": s.sku_code, "name": s.name, "confidence": c}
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
