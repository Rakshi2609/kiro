import io
import pytest
from httpx import ASGITransport, AsyncClient
from PIL import Image

from app.core.config import get_settings
from app.db.database import AsyncSessionLocal
from app.db.models import Customer
from app.db.seed import seed_database
from app.main import app
from app.services.image_utils import normalize_image_for_vision
from app.services.order_agent import approve_and_commit_order, process_inbound_message
from app.services.sie_client import sie_service


@pytest.fixture(autouse=True)
def _disable_live_wa_gateway():
    """Ensures pytest runs never send messages through a live local WhatsApp gateway."""
    settings = get_settings()
    prev = settings.wa_gateway_url
    settings.wa_gateway_url = ""
    try:
        yield
    finally:
        settings.wa_gateway_url = prev


@pytest.mark.asyncio
async def test_full_distributor_pipeline_and_rubric():
    await seed_database()
    async with AsyncSessionLocal() as db:
        gupta = await db.get(Customer, "cust_gupta")
        if gupta:
            gupta.outstanding_balance = 55000.0
            await db.commit()

        # 1. Messy Hinglish SKU match
        res1 = await process_inbound_message(
            db,
            phone_jid="910000000001@s.whatsapp.net",
            sender_name="Tanush",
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
            phone_jid="910000000001@s.whatsapp.net",
            sender_name="Tanush",
            input_format="text",
            text="Naya order: 20 atta aur 5 cold drink bhej do",
        )
        assert res2["gatekeeper"]["decision"] == "NEW_CHAT"
        assert res2["order_status"] == "needs_clarification"
        assert len(res2["structured_json"]["clarifications"]) >= 1

        # 3. Context Gatekeeper must inject context on follow-up
        res3 = await process_inbound_message(
            db,
            phone_jid="910000000001@s.whatsapp.net",
            sender_name="Tanush",
            input_format="text",
            text="Ok make it 2 boxes only",
        )
        assert res3["gatekeeper"]["decision"] == "CONTINUE_THREAD"

        # 4. Credit hold rule for Ayushi S (only 25k remaining)
        res4 = await process_inbound_message(
            db,
            phone_jid="910000000005@s.whatsapp.net",
            sender_name="Ayushi S",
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
        assert jid == "910000000001@s.whatsapp.net"


@pytest.mark.asyncio
async def test_api_health_and_wa_auth_db_persistence():
    await seed_database()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        health = await client.get("/api/v1/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"

        put_res = await client.put(
            "/api/v1/wa-auth/test_sess/creds",
            json={"auth_value": '{"me":{"id":"910000000099@s.whatsapp.net"}}'},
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
            phone_jid="910000000002@s.whatsapp.net",
            sender_name="Nirvik",
            input_format="text",
            text="Naya order: 5 Parle-G family pack bhej do",
        )
        assert res_pg["order_status"] == "pending_approval"
        res_mod = await process_inbound_message(
            db,
            phone_jid="910000000002@s.whatsapp.net",
            sender_name="Nirvik",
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
                "phone_jid": "910000000001@s.whatsapp.net",
                "sender_name": "Tanush",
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
                "phone_jid": "910000000001@s.whatsapp.net",
                "sender_name": "Tanush",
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


@pytest.mark.asyncio
async def test_payment_release_candidate_resolution_exports_and_vision_utils():
    await seed_database()

    # 1. Image vision normalizer resizes oversized photos and infers MIME
    big_img = Image.new("RGB", (2400, 1200), color=(255, 255, 255))
    buf = io.BytesIO()
    big_img.save(buf, format="JPEG")
    norm_bytes, norm_mime, meta = normalize_image_for_vision(
        buf.getvalue(), filename="chit.jpg", media_mime="application/octet-stream"
    )
    assert norm_mime == "image/jpeg"
    assert meta["normalized"] is True
    assert max(meta["width"], meta["height"]) == 1600
    assert len(norm_bytes) > 0

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 2. Candidate SKU resolution turns ambiguous order into pending_approval
        unclear_res = await client.post(
            "/api/v1/simulate",
            data={
                "phone_jid": "910000000001@s.whatsapp.net",
                "sender_name": "Tanush",
                "input_format": "text",
                "text": "Naya order: 4 atta aur 2 cold drink bhej do",
            },
        )
        assert unclear_res.status_code == 200
        unclear_body = unclear_res.json()
        assert unclear_body["order_status"] == "needs_clarification"

        resolved_res = await client.post(
            f"/api/v1/orders/{unclear_body['order_id']}/resolve-items",
            json={
                "resolutions": [
                    {"index": 0, "sku_code": "AASHIRVAAD-5KG", "qty": 4},
                    {"index": 1, "sku_code": "THUMSUP-750ML-12", "qty": 2},
                ]
            },
        )
        assert resolved_res.status_code == 200
        resolved_body = resolved_res.json()
        assert resolved_body["status"] == "pending_approval"
        assert resolved_body["total_amount"] == (4 * 235.0) + (2 * 430.0)

        # 3. Payment recording reduces balance and unlocks held_credit orders
        async with AsyncSessionLocal() as db_setup:
            gupta = await db_setup.get(Customer, "cust_gupta")
            if gupta:
                gupta.outstanding_balance = 55000.0
                await db_setup.commit()

        held_res = await client.post(
            "/api/v1/simulate",
            data={
                "phone_jid": "910000000005@s.whatsapp.net",
                "sender_name": "Ayushi S",
                "input_format": "text",
                "text": "50 Maggi 48 peti bhej do",
            },
        )
        assert held_res.status_code == 200
        assert held_res.json()["order_status"] == "held_credit"

        pay_res = await client.post(
            "/api/v1/customers/cust_gupta/payment",
            json={"amount": 45000.0, "method": "upi", "reference": "UTR-TEST-991"},
        )
        assert pay_res.status_code == 200
        pay_body = pay_res.json()
        assert pay_body["available_credit"] >= 45000.0
        released_ids = [r["order_id"] for r in pay_body["released_orders"]]
        assert held_res.json()["order_id"] in released_ids

        # Restore seeded balance for cust_gupta so Case 5 demo remains a credit-hold showcase
        async with AsyncSessionLocal() as db_restore:
            gupta = await db_restore.get(Customer, "cust_gupta")
            if gupta:
                gupta.outstanding_balance = 55000.0
                await db_restore.commit()

        # 4. Draft purchase bill creation + deletion
        draft_bill = (
            await client.post(
                "/api/v1/purchase-bills/analyze",
                data={"input_format": "text", "text": "2 boxes Maggi 12 wala box"},
            )
        ).json()
        del_bill = await client.delete(f"/api/v1/purchase-bills/{draft_bill['id']}")
        assert del_bill.status_code == 200

        # 5. CSV exports & owner settings
        orders_csv = await client.get("/api/v1/export/orders.csv")
        assert orders_csv.status_code == 200
        assert "order_id,date_utc,status" in orders_csv.text

        bills_csv = await client.get("/api/v1/export/purchase-bills.csv")
        assert bills_csv.status_code == 200
        assert "bill_id,bill_number" in bills_csv.text

        owner_put = await client.put(
            "/api/v1/owner-settings",
            json={"owner_whatsapp_jid": "910000000001", "auto_notify_owner_alerts": True},
        )
        assert owner_put.status_code == 200
        assert owner_put.json()["owner_whatsapp_jid"] == "910000000001@s.whatsapp.net"
        assert owner_put.json()["auto_notify_owner_alerts"] is True

        # Reset owner config cleanly
        await client.put(
            "/api/v1/owner-settings",
            json={"owner_whatsapp_jid": "", "auto_notify_owner_alerts": False},
        )

        # 6. Approve -> Dispatch -> Delivered fulfillment lifecycle + summary revenue check
        app_res = await client.post(
            f"/api/v1/orders/{unclear_body['order_id']}/approve",
            json={"approved_by": "Ops Lead"},
        )
        assert app_res.status_code == 200
        app_body = app_res.json()
        assert app_body["status"] == "approved"
        assert "Order Confirmed!" in app_body["reply_sent"]

        disp_res = await client.post(
            f"/api/v1/orders/{unclear_body['order_id']}/dispatch",
            json={"stage": "dispatched", "dispatch_note": "Tempo MH-12 · ETA 5 PM"},
        )
        assert disp_res.status_code == 200
        disp_body = disp_res.json()
        assert disp_body["status"] == "dispatched"
        assert "Order Dispatched!" in disp_body["reply_sent"]
        assert "Tempo MH-12" in disp_body["reply_sent"]

        deliv_res = await client.post(
            f"/api/v1/orders/{unclear_body['order_id']}/dispatch",
            json={"stage": "delivered"},
        )
        assert deliv_res.status_code == 200
        assert deliv_res.json()["status"] == "delivered"
        assert "Order Delivered!" in deliv_res.json()["reply_sent"]

        rej_committed = await client.post(f"/api/v1/orders/{unclear_body['order_id']}/reject")
        assert rej_committed.status_code == 400

        summary_res = await client.get("/api/v1/daily-summary?scope=all")
        assert summary_res.status_code == 200
        assert summary_res.json()["metrics"]["approved_value"] >= (4 * 235.0) + (2 * 430.0)


def test_offline_parse_order_hinglish_phrases():
    from app.services.gemini_client import GeminiService

    svc = GeminiService()
    assert svc._offline_parse_order("50 Maggi 48 peti bhej do")["items"] == [
        {"raw_name": "Maggi 48", "qty": 50, "unit": "peti"}
    ]
    assert svc._offline_parse_order("do peti Maggi bhej do")["items"] == [
        {"raw_name": "Maggi", "qty": 2, "unit": "peti"}
    ]
    assert svc._offline_parse_order("10 bag Daawat Basmati 5kg please")["items"] == [
        {"raw_name": "Daawat Basmati 5kg", "qty": 10, "unit": "bag"}
    ]
    assert svc._offline_parse_order("20 Daawat Basmati 5kg kal subah bhej do")["items"] == [
        {"raw_name": "Daawat Basmati 5kg", "qty": 20, "unit": "unit"}
    ]
    assert svc._offline_parse_order("4 atta aur 2 cold drink dena")["items"] == [
        {"raw_name": "atta", "qty": 4, "unit": "unit"},
        {"raw_name": "cold drink", "qty": 2, "unit": "unit"},
    ]


@pytest.mark.asyncio
async def test_unlisted_catalog_item_returns_unmatched_not_random_sku():
    from sqlalchemy import select
    from app.db.models import SkuCatalog
    from app.services.sku_matcher import match_sku_item

    async with AsyncSessionLocal() as db:
        has_skus = (await db.execute(select(SkuCatalog.id).limit(1))).scalar_one_or_none()
    if not has_skus:
        await seed_database()

    async with AsyncSessionLocal() as db:
        res = await match_sku_item(db, raw_name="double door refregirator", qty=1, unit="unit")
        assert res["status"] == "unmatched"
        assert res["candidates"] == []
        assert "catalog mein available nahi hai" in res["clarification_question"]
        assert "Parle-G" not in res["clarification_question"]


@pytest.mark.asyncio
async def test_continue_thread_carries_items_on_language_switch_and_bilingual_reply():
    from sqlalchemy import select
    from app.db.models import SkuCatalog
    from app.services.gemini_client import GeminiService

    async with AsyncSessionLocal() as db:
        has_skus = (await db.execute(select(SkuCatalog.id).limit(1))).scalar_one_or_none()
    if not has_skus:
        await seed_database()

    # 1. Verify bilingual English + Hinglish formatting (no Devanagari/Urdu script) for hindi/urdu
    svc = GeminiService()
    prev_key = svc.settings.gemini_api_key
    svc.settings.gemini_api_key = ""
    try:
        from app.services.sie_client import sie_service
        prev_sie = sie_service.settings.sie_api_key
        sie_service.settings.sie_api_key = ""
        try:
            reply, _, _ = svc.draft_reply(
                buyer_name="Tanush",
                language="urdu",
                order_status="needs_clarification",
                items_summary="Pending clarification",
                rule_explanation="Clarification required",
                clarification_questions=["'chawal' mein kaunsa chahiye: Daawat vs India Gate?"],
                total_amount=0.0,
            )
            assert "Hello Tanush" in reply
            assert "Namaste Tanush ji" in reply
        finally:
            sie_service.settings.sie_api_key = prev_sie
    finally:
        svc.settings.gemini_api_key = prev_key

    # 2. Verify CONTINUE_THREAD carries over items when user sends "English"
    async with AsyncSessionLocal() as db:
        r1 = await process_inbound_message(
            db,
            phone_jid="919999888877@s.whatsapp.net",
            sender_name="TestBuyer",
            input_format="text",
            text="Naya order: 2 kg chawal aur 3 packet maggi chahiye",
        )
        assert r1["order_status"] == "needs_clarification"
        assert len(r1["structured_json"]["items"]) >= 1

        r2 = await process_inbound_message(
            db,
            phone_jid="919999888877@s.whatsapp.net",
            sender_name="TestBuyer",
            input_format="text",
            text="English",
        )
        assert r2["gatekeeper"]["decision"] == "CONTINUE_THREAD"
        assert len(r2["structured_json"]["items"]) >= 1
        assert "Order items clear nahi aaye" not in r2["draft_reply"]


@pytest.mark.asyncio
async def test_catalog_inquiry_by_category_and_subcategory():
    from sqlalchemy import select
    from app.db.models import SkuCatalog

    async with AsyncSessionLocal() as db:
        has_skus = (await db.execute(select(SkuCatalog.id).limit(1))).scalar_one_or_none()
    if not has_skus:
        await seed_database()

    async with AsyncSessionLocal() as db:
        r_all = await process_inbound_message(
            db,
            phone_jid="919999888878@s.whatsapp.net",
            sender_name="CatalogBuyer",
            input_format="text",
            text="Share me catalog",
        )
        assert r_all["order_status"] == "catalog_shared"
        assert r_all["guard_status"] == "PASS"
        assert "Atta & Flour" in r_all["draft_reply"]
        assert "Biscuits" in r_all["draft_reply"]

        r_cat = await process_inbound_message(
            db,
            phone_jid="919999888878@s.whatsapp.net",
            sender_name="CatalogBuyer",
            input_format="text",
            text="Biscuits",
        )
        assert r_cat["order_status"] == "catalog_shared"
        assert r_cat["guard_status"] == "PASS"
        assert "Parle-G" in r_cat["draft_reply"]
