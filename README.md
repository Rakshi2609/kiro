Workflow: A B2B FMCG distributor's daily order desk, where sales ops manually read Hinglish texts, Marathi/Hindi voice notes, handwritten chit photos, and PDF purchase orders on WhatsApp and retype them into Tally/ERP after checking stock and credit by hand.
Input: Live WhatsApp messages (or simulator uploads) across 4 formats (text, `.ogg`/`.wav` voice note, handwritten chit `.jpg`/`.png`, and `.pdf` PO) in English, Hinglish, Hindi, and Marathi via an open-source NestJS Baileys gateway backed by PostgreSQL session storage.
Action: A Context Gatekeeper Agent (`gemini-decision-1` + `pgvector`) decides whether to inject open thread history or start a fresh order chat; SIE transcribes/extracts/embeds/reranks messy item names into typed order JSON, enforces stock and buyer credit-limit rules, holds money-committing orders for human approval, checks every outgoing reply with SIE Guard, and sends the approved confirmation back on WhatsApp in the buyer's language.
Proof: Live Next.js Command Center trace + automated 5-case evaluation (`scripts/run_demo_cases.py`) + `pytest` verifying 3+ input formats, 2+ languages, confidence-scored messy SKU matching, "ask instead of guessing" ambiguity handling, credit-limit rule holds, context gating, and SIE Guard enforcement.

Superlinked has permission to republish this project as an example.

# Kiro OrderDesk — Agentic B2B WhatsApp Distributor Copilot

Built for **Infer-a-Thon (Superlinked × GeekRoom — Track 1: Agentic Businesses in India)**.

## What Already Exists & What Kiro OrderDesk Handles Better

| Existing Product | What It Handles | What Kiro OrderDesk Solves That It Doesn't |
|---|---|---|
| **Zoho Inventory / TallyPrime** | Clean structured invoices, GST ledger, stock accounting | Expects manual data entry; cannot parse Hinglish texts, Marathi voice notes, or photos of scratched kirana chits |
| **Interakt / Wati / Bikayi** | Template WhatsApp broadcasts & rigid button-menu catalogues | Breaks on free-form mixed-language orders (`"Maggi 12 wala box"`), lacks confidence-gated SKU matching, credit-rule holds, and thread context gating |

## Architecture

1. **`whatsapp-gateway/` (NestJS + `@whiskeysockets/baileys`)**
   - Connects directly to WhatsApp Web via **QR Code** or **8-digit Pairing Code** (`Linked Devices`).
   - Persists cryptographic WhatsApp session state (`creds` + Signal keys using `BufferJSON`) directly inside **PostgreSQL** (`whatsapp_auth_sessions`).
   - Captures inbound text, voice notes, images, and PDFs and sends approved multilingual replies back to WhatsApp (protected by `WHATSAPP_ALLOWED_JIDS` allowlist).

2. **`backend/` (Python FastAPI + SIE + Gemini)**
   - **SIE (`sie-sdk` / `api.superlinked.com`)**:
     - Audio transcription (Whisper) for Hindi/Marathi/Hinglish voice notes
     - Embeddings (`Qwen/Qwen3-Embedding-4B`) + `pgvector` semantic lookup
     - Cross-encoder reranking (`score`) with calibrated confidence & ambiguity margin checks
     - Zero-shot entity extraction (`extract` / GLiNER)
     - Outgoing reply safety verification (`guard` / Qwen3Guard + policy guard blocking stockout leaks and false confirmations on credit-held/rejected orders)
   - **Context Gatekeeper Agent (`gemini-decision-1` with `gemini-2.5-flash-lite` fallback)**:
     - Evaluates each inbound message against open thread summaries + `pgvector` similarity to decide `CONTINUE_THREAD` vs `NEW_CHAT` before injecting history.
   - **Gemini Multimodal & Vision Hardening (`gemini-2.5-flash` with `gemini-2.5-pro` escalation + Pillow)**:
     - Normalizes EXIF rotation and image dimensions (`image_utils.py`), extracts handwritten chit photos, supplier purchase bills, and PDF POs, and replies naturally in English, Hinglish, Hindi, and Marathi.
   - **Rule, Credit & Buyer Payment Engine**:
     - Stock availability checks (full fill / partial fill / backorder) and buyer credit-limit checks (`credit_limit - outstanding_balance`), with human-in-the-loop approval before committing stock or ledger balances.
     - Customer Stockout Shield: keeps stockout/shortage alerts internal for the distributor owner without telling buyers an item is out of stock.
     - Buyer Payment Recording (`POST /api/v1/customers/{id}/payment`) automatically lowers outstanding balance and unlocks eligible `held_credit` orders for approval.
   - **Purchase Bill Analyzer, Demand-Driven Owner Alerts & Daily Summary**:
     - Upload supplier bills (PDF, photo, or text) to auto-match SKUs, extract or estimate procurement cost & gross margin, edit lines inline, and increment catalog stock in one click.
     - Tracks 7-day buyer demand velocity alongside low-stock SKUs to alert the owner with suggested reorder quantities and estimated procurement costs (with optional WhatsApp alerts & EOD digest dispatch).
     - Exports approved orders and committed purchase bills as Tally/Excel-ready CSVs (`/api/v1/export/orders.csv`, `/api/v1/export/purchase-bills.csv`).

3. **`frontend/` (Next.js App Router + Tailwind CSS)**
   - **`/` (Overview)**: Full-bleed Vanta.js Waves hero with live telemetry, System Flow diagram, interactive WhatsApp-to-Order preview workbench, 6-case evaluation matrix, auto-advancing 5-stage runtime pipeline, and operational safeguards.
   - **`/desk` (Order Desk)**: 3-pane Command Center with paginated buyer threads (7 per page), compact Demo Scenarios runner, Context Gatekeeper & collapsible trace bar, `Order Review | Raw JSON` tabs, sticky reply & approval dock, and floating toast notifications.
   - **`/summary` (Daily Summary)**: Asymmetric operations cockpit with Owner WhatsApp EOD Digest, revenue & order-mix KPIs, proportional format/language telemetry bars, paginated inbound feed & top requested SKUs (7 per page), demand-driven stock & credit alerts, and Orders CSV export.
   - **`/ledger` (Catalog, Credit & Restock)**: Asymmetric 7/5 workspace with **Upload Purchase Bill & Estimate Cost**, paginated searchable SKU catalog (7 per page), buyer credit ledger with **Record Payment** settlement, and internal **Stock & Demand Alerts**.
   - **`/settings` (WhatsApp Connect & Owner Alerts)**: QR Code / 8-digit Pairing Code WhatsApp linking, DB Session Vault inspection, Safe Mode allowlist, and Owner WhatsApp Alerts configuration.

## Quickstart

### 1. Start PostgreSQL + `pgvector`
```bash
cp .env.example .env
# Fill in SIE_API_KEY and GEMINI_API_KEY in .env (optional DEMO_FALLBACK_MODE=true runs deterministic offline fallback when keys are unset)
docker compose up -d postgres
```

### 2. Start Python FastAPI Backend
```bash
cd backend
uv sync
uv run python -m app.db.seed
uv run uvicorn app.main:app --reload --port 8000
```

### 3. Start NestJS WhatsApp Gateway
```bash
cd whatsapp-gateway
npm install
npm run start:dev
```

### 4. Start Next.js Frontend
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` for Overview, `http://localhost:3000/desk` for the Order Desk Command Center, `http://localhost:3000/summary` for the Daily Summary, `http://localhost:3000/ledger` for Catalog, Credit & Purchase Bill Restock, and `http://localhost:3000/settings` to connect WhatsApp and configure Owner Alerts.

### 5. Run Automated Verification & Demo Suite
```bash
cd backend
uv run pytest tests/ -v
uv run python scripts/run_demo_cases.py
```
