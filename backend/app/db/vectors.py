import hashlib
import math
import re
from typing import Iterable


def deterministic_local_embedding(text: str, dim: int = 256) -> list[float]:
    """
    Lightweight character/word n-gram hash embedding used as deterministic fallback
    when SIE_API_KEY is not configured or for ultra-fast local vector indexing.
    """
    vec = [0.0] * dim
    cleaned = re.sub(r"[^a-z0-9\u0900-\u097f]+", " ", text.lower()).strip()
    tokens = cleaned.split()
    features: list[str] = list(tokens)
    for tok in tokens:
        for i in range(max(1, len(tok) - 2)):
            features.append(tok[i : i + 3])
    for feat in features:
        digest = hashlib.sha256(feat.encode("utf-8")).digest()
        idx = int.from_bytes(digest[:2], "big") % dim
        sign = 1.0 if (digest[2] % 2 == 0) else -1.0
        vec[idx] += sign

    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 6) for v in vec]


def cosine_similarity(a: Iterable[float], b: Iterable[float]) -> float:
    a_list = list(a)
    b_list = list(b)
    if not a_list or not b_list or len(a_list) != len(b_list):
        return 0.0
    dot = sum(x * y for x, y in zip(a_list, b_list))
    na = math.sqrt(sum(x * x for x in a_list)) or 1e-9
    nb = math.sqrt(sum(y * y for y in b_list)) or 1e-9
    return max(0.0, min(1.0, dot / (na * nb)))
