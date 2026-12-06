import asyncio
from sqlalchemy import select

from app.db.database import AsyncSessionLocal, init_db
from app.db.models import ConversationThread, Customer, Message, Order, SkuCatalog
from app.db.vectors import deterministic_local_embedding


SEED_CUSTOMERS = [
    {
        "id": "cust_sharma",
        "phone_jid": "919820112233@s.whatsapp.net",
        "name": "Rajesh Sharma",
        "business_name": "Sharma Kirana & Supermart",
        "city": "Pune",
        "preferred_language": "hinglish",
        "credit_limit": 150000.0,
        "outstanding_balance": 28000.0,
        "status": "active",
    },
    {
        "id": "cust_patil",
        "phone_jid": "919765443322@s.whatsapp.net",
        "name": "Suresh Patil",
        "business_name": "Patil Provision Stores",
        "city": "Nashik",
        "preferred_language": "marathi",
        "credit_limit": 120000.0,
        "outstanding_balance": 15000.0,
        "status": "active",
    },
    {
        "id": "cust_gupta",
        "phone_jid": "919811998877@s.whatsapp.net",
        "name": "Vikram Gupta",
        "business_name": "Gupta Traders",
        "city": "Indore",
        "preferred_language": "hindi",
        "credit_limit": 80000.0,
        "outstanding_balance": 55000.0,  # Only 25,000 remaining -> triggers credit hold on large PO!
        "status": "active",
    },
    {
        "id": "cust_mehta",
        "phone_jid": "919898776655@s.whatsapp.net",
        "name": "Kiran Mehta",
        "business_name": "Mehta Daily Needs",
        "city": "Ahmedabad",
        "preferred_language": "en",
        "credit_limit": 200000.0,
        "outstanding_balance": 10000.0,
        "status": "active",
    },
]

SEED_SKUS = [
    {
        "sku_code": "MAG-70G-12",
        "name": "Maggi 2-Min Masala Noodles 70g (12-Pack Box)",
        "category": "Instant Noodles",
        "pack_size": "12 x 70g",
        "unit": "box",
        "unit_price": 168.0,
        "stock_qty": 140,
        "aliases": ["maggi 12 wala box", "maggi 12 pack", "chhota maggi peti", "maggi box 12", "maggi masala 12"],
    },
    {
        "sku_code": "MAG-70G-48",
        "name": "Maggi 2-Min Masala Noodles 70g (48-Pack Master Carton)",
        "category": "Instant Noodles",
        "pack_size": "48 x 70g",
        "unit": "carton",
        "unit_price": 660.0,
        "stock_qty": 45,
        "aliases": ["maggi bada carton", "maggi 48 peti", "maggi master carton"],
    },
    {
        "sku_code": "TATA-SALT-1KG",
        "name": "Tata Salt Iodized 1kg Pack",
        "category": "Staples",
        "pack_size": "1kg",
        "unit": "packet",
        "unit_price": 26.0,
        "stock_qty": 500,
        "aliases": ["tata salt", "tata namak 1kg", "namak packet", "tata salt 1 kilo"],
    },
    {
        "sku_code": "PARLE-G-800G",
        "name": "Parle-G Gold Biscuits 800g Family Pack",
        "category": "Biscuits",
        "pack_size": "800g",
        "unit": "pack",
        "unit_price": 85.0,
        "stock_qty": 220,
        "aliases": ["parle g family pack", "parle-g motha pack", "parle g 800g", "parle biscuit family"],
    },
    {
        "sku_code": "FORTUNE-OIL-1L",
        "name": "Fortune Sunlite Refined Sunflower Oil 1L Pouch",
        "category": "Edible Oil",
        "pack_size": "1L",
        "unit": "pouch",
        "unit_price": 135.0,
        "stock_qty": 180,
        "aliases": ["fortune tel pouch", "fortune oil 1l", "fortune telache pouch", "sunlite oil 1 liter"],
    },
    {
        "sku_code": "FORTUNE-OIL-5L",
        "name": "Fortune Sunlite Refined Sunflower Oil 5L Jar",
        "category": "Edible Oil",
        "pack_size": "5L",
        "unit": "jar",
        "unit_price": 690.0,
        "stock_qty": 60,
        "aliases": ["fortune 5l dabba", "fortune tel can 5 liter"],
    },
    {
        "sku_code": "AASHIRVAAD-5KG",
        "name": "Aashirvaad Shudh Chakki Atta 5kg Bag",
        "category": "Atta & Flour",
        "pack_size": "5kg",
        "unit": "bag",
        "unit_price": 235.0,
        "stock_qty": 90,
        "aliases": ["aashirvaad atta 5kg", "5 kilo atta", "atta 5kg"],
    },
    {
        "sku_code": "AASHIRVAAD-10KG",
        "name": "Aashirvaad Shudh Chakki Atta 10kg Bag",
        "category": "Atta & Flour",
        "pack_size": "10kg",
        "unit": "bag",
        "unit_price": 455.0,
        "stock_qty": 75,
        "aliases": ["aashirvaad atta 10kg", "10 kilo atta", "atta 10kg"],
    },
    {
        "sku_code": "PILLSBURY-5KG",
        "name": "Pillsbury Chakki Fresh Atta 5kg Bag",
        "category": "Atta & Flour",
        "pack_size": "5kg",
        "unit": "bag",
        "unit_price": 225.0,
        "stock_qty": 40,
        "aliases": ["pillsbury atta 5kg", "chakki atta 5kg"],
    },
    {
        "sku_code": "THUMSUP-750ML-12",
        "name": "Thums Up 750ml PET Bottle (12-Pack Case)",
        "category": "Beverages",
        "pack_size": "12 x 750ml",
        "unit": "case",
        "unit_price": 430.0,
        "stock_qty": 65,
        "aliases": ["thums up bottle case", "kala cold drink", "thumsup 750ml"],
    },
    {
        "sku_code": "SPRITE-750ML-12",
        "name": "Sprite 750ml PET Bottle (12-Pack Case)",
        "category": "Beverages",
        "pack_size": "12 x 750ml",
        "unit": "case",
        "unit_price": 430.0,
        "stock_qty": 70,
        "aliases": ["sprite cold drink", "lemon cold drink", "sprite 750ml case"],
    },
    {
        "sku_code": "AMUL-BUTTER-500G",
        "name": "Amul Pasteurised Butter 500g Carton",
        "category": "Dairy",
        "pack_size": "500g",
        "unit": "pack",
        "unit_price": 275.0,
        "stock_qty": 55,
        "aliases": ["amul butter 500", "amul makkhan bada", "butter 500g"],
    },
    {
        "sku_code": "SURF-EXCEL-1KG",
        "name": "Surf Excel Quick Wash Detergent 1kg",
        "category": "Home Care",
        "pack_size": "1kg",
        "unit": "packet",
        "unit_price": 195.0,
        "stock_qty": 110,
        "aliases": ["surf excel 1kg", "kapde dhone ka surf", "surf 1 kilo"],
    },
    {
        "sku_code": "RED-LABEL-250G",
        "name": "Brooke Bond Red Label Tea 250g Pack",
        "category": "Tea & Coffee",
        "pack_size": "250g",
        "unit": "pack",
        "unit_price": 135.0,
        "stock_qty": 130,
        "aliases": ["red label chai patti", "chai patti 250g", "red label 250"],
    },
    {
        "sku_code": "DAWAT-BASMATI-5KG",
        "name": "Daawat Rozana Super Basmati Rice 5kg",
        "category": "Staples",
        "pack_size": "5kg",
        "unit": "bag",
        "unit_price": 410.0,
        "stock_qty": 3,  # Low stock to showcase partial-fill rule!
        "aliases": ["daawat chawal 5kg", "basmati rice 5kg", "chawal 5 kilo"],
    },
    {
        "sku_code": "BRITANNIA-GOODDAY-CASE",
        "name": "Britannia Good Day Cashew Cookies (24-Pack Box)",
        "category": "Biscuits",
        "pack_size": "24 x 100g",
        "unit": "box",
        "unit_price": 460.0,
        "stock_qty": 85,
        "aliases": ["good day box", "good day biscuit peti", "kaju good day"],
    },
    {
        "sku_code": "COLGATE-200G-DOZ",
        "name": "Colgate Strong Teeth 200g (12-Pack Dozen)",
        "category": "Personal Care",
        "pack_size": "12 x 200g",
        "unit": "dozen",
        "unit_price": 1080.0,
        "stock_qty": 40,
        "aliases": ["colgate 200g dozen", "colgate manjan peti", "toothpaste 200g"],
    },
    {
        "sku_code": "DETTOL-SOAP-4PK",
        "name": "Dettol Original Soap 125g (Buy 3 Get 1 Pack)",
        "category": "Personal Care",
        "pack_size": "4 x 125g",
        "unit": "bundle",
        "unit_price": 155.0,
        "stock_qty": 95,
        "aliases": ["dettol sabun bundle", "dettol soap 4 pack"],
    },
]


async def seed_database() -> None:
    await init_db()
    async with AsyncSessionLocal() as db:
        # Upsert customers
        for cust_data in SEED_CUSTOMERS:
            existing = await db.get(Customer, cust_data["id"])
            if not existing:
                db.add(Customer(**cust_data))

        # Upsert SKUs with precomputed embeddings
        for sku_data in SEED_SKUS:
            res = await db.execute(select(SkuCatalog).where(SkuCatalog.sku_code == sku_data["sku_code"]))
            existing_sku = res.scalar_one_or_none()
            embed_text = f"{sku_data['sku_code']} {sku_data['name']} {' '.join(sku_data['aliases'])} {sku_data['category']}"
            emb = deterministic_local_embedding(embed_text, dim=256)
            if not existing_sku:
                cost_p = round(float(sku_data["unit_price"]) * 0.84, 2)
                db.add(SkuCatalog(**sku_data, cost_price=cost_p, embedding=emb))
            else:
                existing_sku.embedding = emb
                if not existing_sku.cost_price:
                    existing_sku.cost_price = round(float(existing_sku.unit_price) * 0.84, 2)

        # Seed one historical open thread for Sharma Kirana so Context Gatekeeper can be tested immediately
        existing_thr = await db.get(ConversationThread, "thr_sharma_open")
        if not existing_thr:
            thr_summary = "Open order discussion for 3 boxes of Maggi 12-Pack Box and 5 packets Tata Salt 1kg awaiting delivery confirmation."
            db.add(
                ConversationThread(
                    id="thr_sharma_open",
                    customer_id="cust_sharma",
                    title="Maggi & Tata Salt Repeat Order",
                    status="awaiting_approval",
                    summary=thr_summary,
                    topic_embedding=deterministic_local_embedding(thr_summary, dim=256),
                )
            )
            db.add(
                Message(
                    id="msg_seed_1",
                    thread_id="thr_sharma_open",
                    direction="inbound",
                    input_format="text",
                    detected_language="hinglish",
                    raw_text="Bhaiya 3 box Maggi 12 wala aur 5 Tata Salt rakh dena subah ke liye",
                    normalized_text="Bhaiya 3 box Maggi 12 wala aur 5 Tata Salt rakh dena subah ke liye",
                    gatekeeper_decision="NEW_CHAT",
                    gatekeeper_confidence=0.96,
                    gatekeeper_reason="Initial order request from Rajesh Sharma.",
                )
            )
            db.add(
                Order(
                    id="ord_seed_1",
                    thread_id="thr_sharma_open",
                    customer_id="cust_sharma",
                    status="pending_approval",
                    total_amount=634.0,
                    structured_json={
                        "items": [
                            {"sku_code": "MAG-70G-12", "name": "Maggi 2-Min Masala Noodles 70g (12-Pack Box)", "qty": 3, "unit": "box", "unit_price": 168.0, "line_total": 504.0, "confidence": 0.94},
                            {"sku_code": "TATA-SALT-1KG", "name": "Tata Salt Iodized 1kg Pack", "qty": 5, "unit": "packet", "unit_price": 26.0, "line_total": 130.0, "confidence": 0.96},
                        ],
                        "delivery_window": "tomorrow morning",
                    },
                    rule_explanation="All items in stock. Order total Rs. 634 within available credit (Rs. 1,22,000 remaining).",
                    guard_status="PASS",
                    guard_reason="Safe B2B confirmation message; pending distributor approval.",
                    draft_reply="Namaste Rajesh ji! Aapke 3 box Maggi (12-Pack) aur 5 packet Tata Salt (Total Rs. 634) ready hain. Dispatch approval ke baad confirm kar rahe hain.",
                )
            )

        await db.commit()
    print(f"Seeded {len(SEED_CUSTOMERS)} customers and {len(SEED_SKUS)} SKUs.")


if __name__ == "__main__":
    asyncio.run(seed_database())
