"""End-to-end 5+1 Infer-a-Thon rubric verification runner."""
import asyncio
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db.database import AsyncSessionLocal
from app.db.seed import seed_database
from app.services.order_agent import process_inbound_message

FIXTURES_DIR = Path(__file__).resolve().parents[1] / "fixtures"


async def main() -> None:
    await seed_database()
    async with AsyncSessionLocal() as db:
        cases = [
            (
                "Case 1: Hinglish Text (Messy SKU Match)",
                dict(
                    phone_jid="919820112233@s.whatsapp.net",
                    sender_name="Rajesh Sharma",
                    input_format="text",
                    text="Bhaiya 5 peti Maggi 12 wala box aur 3 packet Tata Salt bhej dena kal subah",
                ),
            ),
            (
                "Case 2: Marathi Voice Note",
                dict(
                    phone_jid="919765443322@s.whatsapp.net",
                    sender_name="Suresh Patil",
                    input_format="voice",
                    text="",
                    media_bytes=(FIXTURES_DIR / "case2_marathi_voice.wav").read_bytes(),
                    media_filename="case2_marathi_voice.wav",
                    media_mime="audio/wav",
                    transcript_hint="Namaskar dada, kal sakali 10 Parle-G family pack ani 4 Fortune telache pouch pathva",
                ),
            ),
            (
                "Case 3: Handwritten Chit Photo",
                dict(
                    phone_jid="919898776655@s.whatsapp.net",
                    sender_name="Kiran Mehta",
                    input_format="image",
                    text="",
                    media_bytes=(FIXTURES_DIR / "case3_handwritten_chit.png").read_bytes(),
                    media_filename="case3_handwritten_chit.png",
                    media_mime="image/png",
                    transcript_hint="4 Amul butter 500g, 6 Surf Excel 1kg, 5 Red Label chai patti 250g",
                ),
            ),
            (
                "Case 4: Unclear/Ambiguous (Ask Instead of Guessing)",
                dict(
                    phone_jid="919820112233@s.whatsapp.net",
                    sender_name="Rajesh Sharma",
                    input_format="text",
                    text="Naya order: 20 atta aur 5 cold drink bhej do",
                ),
            ),
            (
                "Case 5: PDF PO Credit Rule Hold",
                dict(
                    phone_jid="919811998877@s.whatsapp.net",
                    sender_name="Vikram Gupta",
                    input_format="pdf",
                    text="Attached Purchase Order PDF",
                    media_bytes=(FIXTURES_DIR / "case5_purchase_order.pdf").read_bytes(),
                    media_filename="case5_purchase_order.pdf",
                    media_mime="application/pdf",
                    transcript_hint="100 Maggi 48 peti, 50 Fortune 5L jar",
                ),
            ),
            (
                "Case 6: Context Gatekeeper Follow-Up",
                dict(
                    phone_jid="919820112233@s.whatsapp.net",
                    sender_name="Rajesh Sharma",
                    input_format="text",
                    text="Ok make it 2 boxes only",
                ),
            ),
        ]

        print("\n=== Kiro OrderDesk — 5+1 Rubric Verification ===\n")
        for label, kwargs in cases:
            res = await process_inbound_message(db, **kwargs)
            gk = res["gatekeeper"]
            items = res["structured_json"]["items"]
            item_str = ", ".join(
                f"{i.get('sku_code', i.get('raw_name'))}({i.get('confidence', 0):.2f})"
                for i in items
            )
            print(f"[{label}]")
            print(f"  Format={kwargs['input_format']} | Lang={res['detected_language']} | Gate={gk['decision']} ({gk['confidence']:.2f})")
            print(f"  Items={item_str}")
            print(f"  Status={res['order_status']} | Total=Rs.{res['total_amount']:,.0f} | Guard={res['guard_status']}")
            print(f"  Reply={res['draft_reply']}\n")


if __name__ == "__main__":
    asyncio.run(main())
