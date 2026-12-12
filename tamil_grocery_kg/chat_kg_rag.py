"""Local Knowledge-Graph-Augmented Qwen3:4B Runner via Ollama.

Uses `kg_engine.py` to ground spoken Tamil / Tanglish grocery requests against
`knowledge_graph.json`, then queries the local Ollama `tamil-grocery-qwen3`
(or `qwen3:4b`) model with zero external dependencies.
"""

from __future__ import annotations

import argparse
import json
import re
import time
import urllib.error
import urllib.request

from kg_engine import TamilGroceryKG

OLLAMA_URL = "http://localhost:11434/api/chat"


def ask_shopkeeper(
    customer_text: str,
    model: str = "tamil-grocery-qwen3",
    kg: TamilGroceryKG | None = None,
) -> tuple[str, str]:
    """Return (kg_context, model_reply) for a customer grocery request."""
    kg = kg or TamilGroceryKG()
    kg_context = kg.retrieve_context(customer_text)

    payload = {
        "model": model,
        "stream": False,
        "think": False,
        "options": {"num_ctx": 1536, "num_predict": 180},
        "messages": [
            {
                "role": "user",
                "content": f"{kg_context}\n\nCustomer: {customer_text}",
            }
        ],
    }

    req = urllib.request.Request(
        OLLAMA_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        t0 = time.perf_counter()
        with urllib.request.urlopen(req, timeout=300) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            elapsed = time.perf_counter() - t0
            raw = data["message"]["content"].strip()
            cleaned = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL).strip()
            return kg_context, f"{cleaned}\n\n[Latency: {elapsed:.2f}s]"
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Could not reach Ollama at {OLLAMA_URL}: {exc}") from exc


def main() -> None:
    parser = argparse.ArgumentParser(description="Test KG-RAG Tamil Grocery Shopkeeper on Ollama.")
    parser.add_argument(
        "--query",
        type=str,
        default="அண்ணே, ஒரு கிலோ துவரம் பருப்பு, அரை கிலோ வேர்க்கடலை, கால் கிலோ ஜீனி கொடுங்கண்ணே",
        help="Customer message in Tamil or Tanglish.",
    )
    parser.add_argument("--model", type=str, default="tamil-grocery-qwen3")
    args = parser.parse_args()

    kg_ctx, reply = ask_shopkeeper(args.query, model=args.model)
    print("=== KNOWLEDGE GRAPH CONTEXT ===")
    print(kg_ctx)
    print("\n=== QWEN3:4B SHOPKEEPER REPLY ===")
    print(reply)


if __name__ == "__main__":
    main()
