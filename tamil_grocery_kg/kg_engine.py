"""Knowledge Graph Engine for Tamil Nadu Local Grocery Orders.

Loads `knowledge_graph.json` and provides:
- Alias resolution across Tamil script, Tanglish, and regional variants
- Quantity & local unit extraction (கிலோ, அரை கிலோ, கால் கிலோ, படி, etc.)
- Graph traversal for substitutes and culinary pairings (dishes)
- Structured KG context formatting for RAG and SFT dataset generation
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

KG_PATH = Path(__file__).parent / "knowledge_graph.json"

TAMIL_NUMBER_WORDS: dict[str, float] = {
    "ஒரு": 1.0,
    "oru": 1.0,
    "ரெண்டு": 2.0,
    "இரண்டு": 2.0,
    "rendu": 2.0,
    "மூணு": 3.0,
    "மூன்று": 3.0,
    "moonu": 3.0,
    "நாலு": 4.0,
    "நான்கு": 4.0,
    "naalu": 4.0,
    "அஞ்சு": 5.0,
    "ஐந்து": 5.0,
    "anju": 5.0,
    "பத்து": 10.0,
    "pathu": 10.0,
}


@dataclass
class MatchedItem:
    item_id: str
    canonical_en: str
    canonical_ta: str
    matched_alias: str
    category: str
    quantity: str | None = None
    unit_ta: str | None = None
    unit_en: str | None = None
    typical_price_inr: int = 0
    regional_notes: str = ""
    substitutes: list[str] = field(default_factory=list)
    dishes: list[str] = field(default_factory=list)


class TamilGroceryKG:
    """In-memory Knowledge Graph for Tamil Nadu local grocery terms."""

    def __init__(self, kg_path: Path = KG_PATH) -> None:
        with kg_path.open("r", encoding="utf-8") as f:
            self.raw: dict[str, Any] = json.load(f)

        self.items_by_id: dict[str, dict[str, Any]] = {
            item["id"]: item for item in self.raw["items"]
        }
        self.dishes_by_id: dict[str, dict[str, Any]] = {
            dish["id"]: dish for dish in self.raw["dishes"]
        }
        self.units: list[dict[str, Any]] = self.raw["units"]

        # Build longest-first alias index so multi-word aliases like
        # "நாட்டு சர்க்கரை" or "thuvaram paruppu" match before "சர்க்கரை" / "paruppu".
        alias_pairs: list[tuple[str, str]] = []
        for item in self.raw["items"]:
            for alias in item["aliases_ta"] + item["aliases_tanglish"]:
                alias_pairs.append((alias.lower().strip(), item["id"]))
        alias_pairs.sort(key=lambda pair: len(pair[0]), reverse=True)
        self._alias_index: list[tuple[str, str]] = alias_pairs

        unit_pairs: list[tuple[str, dict[str, Any]]] = []
        for unit in self.units:
            for alias in unit["aliases"]:
                unit_pairs.append((alias.lower().strip(), unit))
        unit_pairs.sort(key=lambda pair: len(pair[0]), reverse=True)
        self._unit_index: list[tuple[str, dict[str, Any]]] = unit_pairs

    def _find_quantity_near(self, text_lower: str, match_start: int) -> tuple[str | None, str | None, str | None]:
        """Look immediately before (and slightly after) an item mention for quantity + unit."""
        window_start = max(0, match_start - 32)
        prefix = text_lower[window_start:match_start]
        # Stop at the nearest clause separator so quantities from a previous item don't bleed over.
        for sep in (",", " மற்றும் ", " apram ", " and "):
            if sep in prefix:
                prefix = prefix.rsplit(sep, 1)[-1]
        prefix = prefix.strip()

        unit_ta = None
        unit_en = None
        qty = None

        for u_alias, u_obj in self._unit_index:
            if u_alias in prefix:
                unit_ta = u_obj["tamil"]
                unit_en = u_obj["canonical"]
                break

        num_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:kg|g|gm|l|ltr|ml|kilo|packet|pkt)?\s*$", prefix)
        if num_match:
            qty = num_match.group(1)
        else:
            for word, val in TAMIL_NUMBER_WORDS.items():
                if re.search(rf"(?:^|\s){re.escape(word)}(?:\s|$)", prefix):
                    qty = str(int(val)) if val.is_integer() else str(val)
                    break

        if unit_en in {"500g", "250g", "750g", "100g", "50g", "500ml"} and qty is None:
            qty = "1"

        return qty, unit_ta, unit_en

    def extract_entities(self, text: str) -> list[MatchedItem]:
        """Extract grocery items, quantities, and local units from Tamil/Tanglish text."""
        text_lower = text.lower()
        found: list[MatchedItem] = []
        seen_ids: set[str] = set()
        occupied_spans: list[tuple[int, int]] = []

        for alias, item_id in self._alias_index:
            if item_id in seen_ids:
                continue

            # For ASCII aliases, enforce word boundaries to avoid partial hits inside words.
            if alias.isascii():
                pattern = re.compile(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])")
                match = pattern.search(text_lower)
                if not match:
                    continue
                span = match.span()
            else:
                idx = text_lower.find(alias)
                if idx == -1:
                    continue
                span = (idx, idx + len(alias))

            if any(not (span[1] <= s or span[0] >= e) for s, e in occupied_spans):
                continue

            occupied_spans.append(span)
            seen_ids.add(item_id)
            item = self.items_by_id[item_id]
            qty, unit_ta, unit_en = self._find_quantity_near(text_lower, span[0])

            found.append(
                MatchedItem(
                    item_id=item_id,
                    canonical_en=item["canonical_en"],
                    canonical_ta=item["canonical_ta"],
                    matched_alias=alias,
                    category=item["category"],
                    quantity=qty,
                    unit_ta=unit_ta or item["default_unit"],
                    unit_en=unit_en or item["default_unit"],
                    typical_price_inr=item["typical_price_inr"],
                    regional_notes=item["regional_notes"],
                    substitutes=[
                        self.items_by_id[sub]["canonical_ta"]
                        for sub in item.get("substitutes", [])
                        if sub in self.items_by_id
                    ],
                    dishes=[
                        self.dishes_by_id[d]["name_ta"]
                        for d in item.get("dishes", [])
                        if d in self.dishes_by_id
                    ],
                )
            )

        return found

    def find_dish_mentions(self, text: str) -> list[dict[str, Any]]:
        """Detect if the customer mentioned a dish (e.g., sambar, idli, pongal) to suggest ingredients."""
        text_lower = text.lower()
        matched_dishes = []
        for dish in self.raw["dishes"]:
            if dish["name_ta"] in text or dish["name_en"].lower() in text_lower or dish["id"].replace("_", " ") in text_lower:
                ingredients = [
                    {
                        "ta": self.items_by_id[iid]["canonical_ta"],
                        "en": self.items_by_id[iid]["canonical_en"],
                    }
                    for iid in dish["ingredients"]
                    if iid in self.items_by_id
                ]
                matched_dishes.append(
                    {
                        "id": dish["id"],
                        "name_ta": dish["name_ta"],
                        "name_en": dish["name_en"],
                        "ingredients": ingredients,
                    }
                )
        return matched_dishes

    def retrieve_context(self, text: str) -> str:
        """Build a concise Knowledge Graph context block for LLM prompting."""
        items = self.extract_entities(text)
        dishes = self.find_dish_mentions(text)

        if not items and not dishes:
            return "KG Context: No specific grocery items matched in local Tamil Nadu Knowledge Graph."

        lines: list[str] = ["KG Context (Tamil Nadu Grocery Knowledge Graph):"]
        for m in items:
            qty_str = f"{m.quantity or '1'} {m.unit_ta}"
            sub_str = f" | Substitutes: {', '.join(m.substitutes)}" if m.substitutes else ""
            lines.append(
                f"- [{m.matched_alias}] -> {m.canonical_ta} ({m.canonical_en}) | "
                f"Est. Qty: {qty_str} | ~₹{m.typical_price_inr}/{m.unit_en}{sub_str}"
            )

        for d in dishes:
            ing_list = ", ".join(f"{i['ta']} ({i['en']})" for i in d["ingredients"])
            lines.append(f"- Dish [{d['name_ta']} / {d['name_en']}] needs: {ing_list}")

        return "\n".join(lines)


if __name__ == "__main__":
    kg = TamilGroceryKG()
    samples = [
        "அண்ணே, ஒரு கிலோ துவரம் பருப்பு, அரை கிலோ வேர்க்கடலை, கால் கிலோ ஜீனி கொடுங்கண்ணே",
        "Anna 2 kg ponni arisi, arai kilo mallattai, oru packet kal uppu podunga",
        "சாம்பார் வைக்கணும் அண்ணாச்சி, என்னென்ன வேணும்?",
    ]
    for s in samples:
        print("INPUT:", s)
        print(kg.retrieve_context(s))
        print("-" * 60)
