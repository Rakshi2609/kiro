import pytest
from httpx import ASGITransport, AsyncClient

from app.db.database import AsyncSessionLocal
from app.db.seed import seed_database
from app.main import app
from app.services.order_agent import approve_and_commit_order, process_inbound_message
from app.services.sie_client import sie_service


@pytest.mark.asyncio
async def test_full_distributor_pipeline_and_rubric():
    await seed_database()
    async with AsyncSessionLocal() as db:
        # 1. Messy Hinglish SKU match
        res1 = await process_inbound_message(
            db,
            phone_jid="919820112233@s.whatsapp.net",
            sender_name="Rajesh Sharma",
            input_format="text",
            text="Bhaiya 5 peti Maggi 12 wala box aur 3 packet Tata Salt bhej dena",
        )
        assert res1["order_status"] == "pending_approval"
        assert res1["guard_status"] == "PASS"
        skus = [i.get("sku_code") for i in res1["structured_json"]["items"]]
        assert "MAG-70G-12" in skus
        assert "TATA-SALT-1KG" in skus

        # 2. Ambiguous request must ask instead of guessing
        res2 = await process_inbound_message(
            db,
            phone_jid="919820112233@s.whatsapp.net",
            sender_name="Rajesh Sharma",
            input_format="text",
            text="Naya order: 20 atta aur 5 cold drink bhej do",
        )
        assert res2["gatekeeper"]["decision"] == "NEW_CHAT"
        assert res2["order_status"] == "needs_clarification"
        assert len(res2["structured_json"]["clarifications"]) >= 1

        # 3. Context Gatekeeper must inject context on follow-up
        res3 = await process_inbound_message(
            db,
            phone_jid="919820112233@s.whatsapp.net",
            sender_name="Rajesh Sharma",
            input_format="text",
            text="Ok make it 2 boxes only",
        )
        assert res3["gatekeeper"]["decision"] == "CONTINUE_THREAD"

        # 4. Credit hold rule for Vikram Gupta (only 25k remaining)
        res4 = await process_inbound_message(
            db,
            phone_jid="919811998877@s.whatsapp.net",
            sender_name="Vikram Gupta",
            input_format="text",
            text="100 Maggi 48 peti aur 50 Fortune 5L jar bhej do",
        )
        assert res4["order_status"] == "held_credit"
        assert res4["total_amount"] > 25000.0

        # 5. SIE Guard blocks false dispatch confirmation on credit-held order
        g_status, _, _, _ = sie_service.guard_reply(
            reply_text="Your order is Order Confirmed and Dispatched!",
            order_status="held_credit",
            total_amount=90000.0,
        )
        assert g_status == "BLOCKED"

        # 6. Human approval commits order
        approved_order, jid = await approve_and_commit_order(db, res1["order_id"], approved_by="Tester")
        assert approved_order.status == "approved"
        assert jid == "919820112233@s.whatsapp.net"


@pytest.mark.asyncio
async def test_api_health_and_wa_auth_db_persistence():
    await seed_database()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        health = await client.get("/api/v1/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"

        put_res = await client.put(
            "/api/v1/wa-auth/test_sess/creds",
            json={"auth_value": '{"me":{"id":"919999999999@s.whatsapp.net"}}'},
        )
        assert put_res.status_code == 200

        get_res = await client.get("/api/v1/wa-auth/test_sess/creds")
        assert get_res.status_code == 200
        assert get_res.json()["found"] is True

        del_res = await client.delete("/api/v1/wa-auth/test_sess")
        assert del_res.status_code == 200
