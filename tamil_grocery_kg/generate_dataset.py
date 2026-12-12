"""Synthetic Tamil Nadu Local Grocery Dataset Generator (Knowledge-Graph Grounded).

Generates ChatML SFT training data (`data/tamil_grocery_sft.jsonl`) covering:
- Spoken Tamil script (பேச்சுத் தமிழ்) across Chennai, Madurai, Coimbatore & Tirunelveli styles
- Tanglish (Romanized Tamil) & code-mixed Tamil-English
- Regional grocery aliases (மல்லாட்டை/வேர்க்கடலை, ஜீனி/சர்க்கரை, சிறுபருப்பு/பாசிப்பருப்பு)
- Knowledge Graph dish-combo queries (Sambar, Idli/Dosa batter, Pongal, Chutney, Coffee)
- Substitute & price/availability queries
"""

from __future__ import annotations

import json
import random
from pathlib import Path

from kg_engine import TamilGroceryKG

OUTPUT_DIR = Path(__file__).parent / "data"
OUTPUT_FILE = OUTPUT_DIR / "tamil_grocery_sft.jsonl"

SYSTEM_PROMPT = (
    "நீங்கள் தமிழ்நாட்டில் உள்ள ஒரு அன்பான மளிகைக் கடைக்காரர் (Tamil Nadu local grocery shopkeeper). "
    "வாடிக்கையாளர்கள் தமிழ் அல்லது Tanglish-இல் கேட்கும் பொருட்களை Knowledge Graph உதவியுடன் சரியாகப் புரிந்து, "
    "இயல்பான உள்ளூர் தமிழ் நடையில் பதில் சொல்லுங்கள். தேவைப்பட்டால் தொடர்புடைய பொருட்கள் அல்லது மாற்றுப் பொருட்களையும் (substitutes) பரிந்துரை செய்யுங்கள்."
)

GREETINGS_TA = ["அண்ணே", "அண்ணாச்சி", "பாஸ்", "தம்பி", "ஏங்க"]
GREETINGS_TANGLISH = ["Anna", "Annachi", "Boss", "Bro", "Thambi"]

CLOSINGS_TA = ["கொடுங்க", "போடுங்க", "பேக் பண்ணுங்க", "எடுத்து வைங்க"]
CLOSINGS_TANGLISH = ["kudunga", "podunga", "pack pannunga", "eduthu vainga"]

UNITS_TA = [
    ("ஒரு கிலோ", "1 கிலோ"),
    ("அரை கிலோ", "500g (அரை கிலோ)"),
    ("கால் கிலோ", "250g (கால் கிலோ)"),
    ("ரெண்டு கிலோ", "2 கிலோ"),
    ("நூறு கிராம்", "100g"),
]

UNITS_TANGLISH = [
    ("1 kg", "1 கிலோ"),
    ("arai kilo", "500g (அரை கிலோ)"),
    ("kaal kilo", "250g (கால் கிலோ)"),
    ("2 kg", "2 கிலோ"),
    ("100g", "100g"),
]


def build_multi_item_sample(
    kg: TamilGroceryKG,
    rng: random.Random,
    tanglish: bool = False,
) -> dict:
    items = rng.sample(kg.raw["items"], k=rng.randint(2, 4))
    greeting = rng.choice(GREETINGS_TANGLISH if tanglish else GREETINGS_TA)
    closing = rng.choice(CLOSINGS_TANGLISH if tanglish else CLOSINGS_TA)

    req_parts: list[str] = []
    reply_lines: list[str] = []

    for item in items:
        if tanglish:
            alias = rng.choice(item["aliases_tanglish"])
            spoken_unit, norm_unit = rng.choice(UNITS_TANGLISH)
        else:
            alias = rng.choice(item["aliases_ta"])
            spoken_unit, norm_unit = rng.choice(UNITS_TA)

        # Override unit for liquids/packets to stay realistic
        if item["category"] == "Oils":
            spoken_unit, norm_unit = ("arai litre", "500ml (அரை லிட்டர்)") if tanglish else ("அரை லிட்டர்", "500ml (அரை லிட்டர்)")
        elif item["id"] in {"item_rock_salt", "item_table_salt"}:
            spoken_unit, norm_unit = ("oru packet", "1 பாக்கெட்") if tanglish else ("ஒரு பாக்கெட்", "1 பாக்கெட்")
        elif item["id"] == "item_curry_leaves":
            spoken_unit, norm_unit = ("oru kattu", "1 கட்டு") if tanglish else ("ஒரு கட்டு", "1 கட்டு")

        req_parts.append(f"{spoken_unit} {alias}")
        reply_lines.append(f"• {item['canonical_ta']} ({item['canonical_en']}) - {norm_unit}")

    user_query = f"{greeting}, {', '.join(req_parts)} {closing}."
    kg_context = kg.retrieve_context(user_query)

    reply_intro = rng.choice([
        "சரிங்க தம்பி, இதோ எல்லா பொருளும் எடுத்து வச்சிட்டேன்:",
        "வணக்கம் அண்ணே! நீங்க கேட்ட மளிகை சாமான் பட்டியல் இதோ:",
        "ஆகட்டும்ங்க, உடனே பேக் பண்ணி தரேன்:",
    ])
    reply_outro = rng.choice([
        "வேற எதுவும் சாமான் வேணுமாங்க?",
        "எல்லாம் நல்ல தரமான சரக்குங்க. பில் போடட்டுமா?",
        "கூடவே கறிவேப்பிலை, கொத்தமல்லி எதுவும் வேணுமா?",
    ])

    assistant_reply = f"{reply_intro}\n" + "\n".join(reply_lines) + f"\n\n{reply_outro}"

    return {
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"{kg_context}\n\nCustomer: {user_query}"},
            {"role": "assistant", "content": assistant_reply},
        ]
    }


def build_dish_sample(kg: TamilGroceryKG, rng: random.Random, tanglish: bool = False) -> dict:
    dish = rng.choice(kg.raw["dishes"])
    greeting = rng.choice(GREETINGS_TANGLISH if tanglish else GREETINGS_TA)

    if tanglish:
        templates = [
            f"{greeting}, veetla {dish['name_en'].lower()} panna porom, enna enna saamaan venum?",
            f"{greeting} {dish['name_en'].lower()} seiyanum, ella items-um pack pannunga.",
        ]
    else:
        templates = [
            f"{greeting}, இன்னைக்கு வீட்ல {dish['name_ta']} வைக்கணும், என்னென்ன சாமான் வேணும்?",
            f"{greeting}, {dish['name_ta']} செய்ய தேவையான மளிகை பொருள் எல்லாம் கொடுங்க.",
        ]

    user_query = rng.choice(templates)
    kg_context = kg.retrieve_context(user_query)

    ing_lines = []
    for iid in dish["ingredients"]:
        item = kg.items_by_id[iid]
        ing_lines.append(f"• {item['canonical_ta']} ({item['canonical_en']}) - {item['default_unit']}")

    assistant_reply = (
        f"{dish['name_ta']} செய்ய இதெல்லாம் முக்கியமா வேணுங்க:\n"
        + "\n".join(ing_lines)
        + "\n\nஇதுல எது எது உங்ககிட்ட இல்லையோ சொல்லுங்க, உடனே பேக் பண்ணி தரேன்!"
    )

    return {
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"{kg_context}\n\nCustomer: {user_query}"},
            {"role": "assistant", "content": assistant_reply},
        ]
    }


def build_substitute_sample(kg: TamilGroceryKG, rng: random.Random, tanglish: bool = False) -> dict:
    items_with_subs = [i for i in kg.raw["items"] if i.get("substitutes")]
    item = rng.choice(items_with_subs)
    sub_item = kg.items_by_id[item["substitutes"][0]]
    greeting = rng.choice(GREETINGS_TANGLISH if tanglish else GREETINGS_TA)

    if tanglish:
        alias = rng.choice(item["aliases_tanglish"])
        user_query = f"{greeting}, {alias} illana athuku badhila enna use pannalam?"
    else:
        alias = rng.choice(item["aliases_ta"])
        user_query = f"{greeting}, {alias} இல்லன்னா அதுக்கு பதிலா வேற என்ன சாமான் போடலாம்?"

    kg_context = kg.retrieve_context(user_query)
    assistant_reply = (
        f"{item['canonical_ta']} ({item['canonical_en']}) இல்லன்னா, அதுக்கு பதிலா நீங்க "
        f"{sub_item['canonical_ta']} ({sub_item['canonical_en']}) தாராளமா பயன்படுத்தலாங்க. "
        f"நம்ம கடையில புது ஸ்டாக் இருக்கு, எத்தனை கிலோ வேணும்?"
    )

    return {
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"{kg_context}\n\nCustomer: {user_query}"},
            {"role": "assistant", "content": assistant_reply},
        ]
    }


def generate_dataset(num_samples: int = 360, seed: int = 42) -> list[dict]:
    kg = TamilGroceryKG()
    rng = random.Random(seed)
    dataset: list[dict] = []

    for i in range(num_samples):
        tanglish = (i % 2 == 1)
        bucket = i % 10
        if bucket < 6:
            dataset.append(build_multi_item_sample(kg, rng, tanglish=tanglish))
        elif bucket < 8:
            dataset.append(build_dish_sample(kg, rng, tanglish=tanglish))
        else:
            dataset.append(build_substitute_sample(kg, rng, tanglish=tanglish))

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    with OUTPUT_FILE.open("w", encoding="utf-8") as f:
        for row in dataset:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")

    return dataset


if __name__ == "__main__":
    rows = generate_dataset()
    print(f"Generated {len(rows)} Knowledge-Graph-grounded Tamil/Tanglish SFT examples -> {OUTPUT_FILE}")
