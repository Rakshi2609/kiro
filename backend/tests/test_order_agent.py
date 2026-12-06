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


@pytest.mark.asyncio
async def test_daily_summary_and_bugfix_guards():
    await seed_database()
    async with AsyncSessionLocal() as db:
        # Non-Maggi follow-up should keep Parle-G instead of hardcoding Maggi
        res_pg = await process_inbound_message(
            db,
            phone_jid="919765443322@s.whatsapp.net",
            sender_name="Suresh Patil",
            input_format="text",
            text="Naya order: 5 Parle-G family pack bhej do",
        )
        assert res_pg["order_status"] == "pending_approval"
        res_mod = await process_inbound_message(
            db,
            phone_jid="919765443322@s.whatsapp.net",
            sender_name="Suresh Patil",
            input_format="text",
            text="Ok make it 2 packs only",
        )
        assert res_mod["gatekeeper"]["decision"] == "CONTINUE_THREAD"
        mod_skus = [i.get("sku_code") for i in res_mod["structured_json"]["items"]]
        assert "PARLE-G-800G" in mod_skus

        # Approving modified order succeeds, re-approving fails
        approved, _ = await approve_and_commit_order(db, res_mod["order_id"], approved_by="Tester")
        assert approved.status == "approved"
        with pytest.raises(ValueError, match="already 'approved'"):
            await approve_and_commit_order(db, res_mod["order_id"], approved_by="Tester")

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Rejecting an already approved order must return 400
        rej_res = await client.post(f"/api/v1/orders/{res_mod['order_id']}/reject")
        assert rej_res.status_code == 400

        # Invalid base64 in /ingest/whatsapp must return 400 instead of 500
        bad_b64 = await client.post(
            "/api/v1/ingest/whatsapp",
            json={
                "phone_jid": "919820112233@s.whatsapp.net",
                "sender_name": "Rajesh Sharma",
                "input_format": "image",
                "media_base64": "not-valid-base64!!!",
            },
        )
        assert bad_b64.status_code == 400

        # Daily Summary endpoint (today + all scope)
        sum_day = await client.get("/api/v1/daily-summary?scope=day")
        assert sum_day.status_code == 200
        body = sum_day.json()
        assert body["metrics"]["inbound_messages"] >= 1
        assert body["metrics"]["total_orders"] >= 1
        assert len(body["incoming_feed"]) >= 1
        assert len(body["top_skus"]) >= 1
        assert "eod_digest" in body and len(body["eod_digest"]) > 20

        sum_all = await client.get("/api/v1/daily-summary?scope=all")
        assert sum_all.status_code == 200
        assert sum_all.json()["scope"] == "all"

        bad_date = await client.get("/api/v1/daily-summary?date=not-a-date")
        assert bad_date.status_code == 400


@pytest.mark.asyncio
async def test_purchase_bill_restock_and_demand_alerts():
    await seed_database()
    # Guard must block customer replies that leak stockout phrasing
    blocked_status, _, _, _ = sie_service.guard_reply(
        reply_text="Sorry, Daawat Basmati 5kg is out of stock right now.",
        order_status="pending_approval",
        total_amount=1230.0,
    )
    assert blocked_status == "BLOCKED"

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Buyer requests low-stock Daawat Basmati -> reply must not leak stockout
        sim_res = await client.post(
            "/api/v1/simulate",
            data={
                "phone_jid": "919820112233@s.whatsapp.net",
                "sender_name": "Rajesh Sharma",
                "input_format": "text",
                "text": "10 bag Daawat Basmati 5kg bhej dena",
            },
        )
        assert sim_res.status_code == 200
        sim_body = sim_res.json()
        assert "out of stock" not in sim_body["draft_reply"].lower()
        assert "only " not in sim_body["draft_reply"].lower()
        assert len(sim_body["structured_json"]["internal_stock_alerts"]) >= 1

        # Inventory alerts should surface Daawat Basmati with buyer demand & reorder cost
        alerts_res = await client.get("/api/v1/inventory/alerts?lookback_days=7")
        assert alerts_res.status_code == 200
        alerts_data = alerts_res.json()
        assert alerts_data["alert_count"] >= 1
        daawat_alert = next(
            (a for a in alerts_data["alerts"] if a["sku_code"] == "DAWAT-BASMATI-5KG"),
            None,
        )
        assert daawat_alert is not None
        assert daawat_alert["recent_buyers_count"] >= 1
        assert daawat_alert["estimated_reorder_cost"] > 0

        # Snapshot stock before purchase bill restock
        cat_before = {c["sku_code"]: c["stock_qty"] for c in (await client.get("/api/v1/catalog")).json()}

        # Analyze a supplier purchase bill (one item with @ cost, one estimated from catalog)
        analyze_res = await client.post(
            "/api/v1/purchase-bills/analyze",
            data={
                "input_format": "text",
                "supplier_name": "Metro Wholesale",
                "text": "10 boxes Maggi 12 wala box\n10 boxes Britannia Good Day @ 385",
            },
        )
        assert analyze_res.status_code == 200
        bill = analyze_res.json()
        assert bill["status"] == "draft"
        assert len(bill["items"]) == 2
        assert bill["estimated_cost"] > 0
        assert bill["estimated_margin"] > 0

        # Confirm bill and verify catalog stock increments automatically
        confirm_res = await client.post(f"/api/v1/purchase-bills/{bill['id']}/confirm")
        assert confirm_res.status_code == 200
        confirmed = confirm_res.json()
        assert confirmed["status"] == "committed"

        cat_after = {c["sku_code"]: c["stock_qty"] for c in (await client.get("/api/v1/catalog")).json()}
        assert cat_after["MAG-70G-12"] == cat_before["MAG-70G-12"] + 10
        assert cat_after["BRITANNIA-GOODDAY-CASE"] == cat_before["BRITANNIA-GOODDAY-CASE"] + 10

        # Re-confirming an already committed bill must fail cleanly
        reconfirm = await client.post(f"/api/v1/purchase-bills/{bill['id']}/confirm")
        assert reconfirm.status_code == 400
