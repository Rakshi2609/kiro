# Kiro OrderDesk

Agentic B2B WhatsApp Distributor Copilot

Built for Infer-a-Thon (Superlinked x GeekRoom - Track 1: Agentic Businesses in India).
Superlinked has permission to republish this project as an example.

## The Problem

A B2B FMCG distributor's daily order desk runs on manual work. Sales operations staff read Hinglish texts, Marathi and Hindi voice notes, handwritten kirana chit photos, and PDF purchase orders arriving on WhatsApp, then retype them into Tally or an ERP after checking stock and buyer credit by hand. The process is slow, error-prone, and cannot scale.

## What Kiro OrderDesk Does

Kiro OrderDesk turns unstructured B2B WhatsApp orders into verified, SKU-matched, credit-checked transactions with human-in-the-loop approval before any stock or ledger balance is committed.

It parses free-form mixed-language messages across four formats - text, voice notes, handwritten chit photos, and PDF purchase orders - in English, Hinglish, Hindi, and Marathi. A Context Gatekeeper Agent decides whether to continue an open thread or start a fresh chat. SIE transcribes, extracts, embeds, and reranks messy item names into typed order JSON, enforces stock and buyer credit-limit rules, holds money-committing orders for human approval, checks every outgoing reply with SIE Guard, and sends the approved confirmation back on WhatsApp in the buyer's language.

## Live Screenshots

### Overview (/)
![Overview Landing Page](docs/screenshots/overview.png)

### Order Desk Command Center (/desk)
![Order Desk 3-Pane Workspace](docs/screenshots/desk.png)

### Daily Summary and EOD Operations (/summary)
![Daily Summary Dashboard](docs/screenshots/summary.png)

### Catalog, Credit, and Purchase Bill Restock (/ledger)
![Catalog, Credit Ledger and Restock](docs/screenshots/ledger.png)

### WhatsApp Connect and Owner Alerts (/settings)
![WhatsApp Settings and Owner Alerts](docs/screenshots/settings.png)

## What Already Exists and What Kiro OrderDesk Handles Better

| Existing Product | What It Handles | What Kiro OrderDesk Solves That It Does Not |
|---|---|---|
| Zoho Inventory / TallyPrime | Clean structured invoices, GST ledger, stock accounting | Expects manual data entry; cannot parse Hinglish texts, Marathi voice notes, or photos of scratched kirana chits |
| Interakt / Wati / Bikayi | Template WhatsApp broadcasts and rigid button-menu catalogues | Breaks on free-form mixed-language orders, lacks confidence-gated SKU matching, credit-rule holds, and thread context gating |

## Key Features and Safeguards

### Multimodal and Multilingual Ingestion (4 Formats, 4 Languages)
Processes WhatsApp text, voice notes (.ogg/.wav via SIE Whisper), handwritten chit photos (EXIF-normalized via Pillow plus Gemini Flash/Pro vision), and PDF purchase orders (pypdf) across English, Hinglish, Hindi, and Marathi.

### Context Gatekeeper Agent (gemini-decision-1)
Evaluates each inbound message against open thread summaries and vector similarity to decide CONTINUE_THREAD (follow-up edits) versus NEW_CHAT, preventing stale order leakage.

### 108-SKU Catalog, SIE Reranking, and No-Guessing Threshold
Seeds 108 priced Indian FMCG SKUs aligned with Qwen/Qwen3-Embedding-4B document vectors, combined with fuzzy typo and pack recall, fastino/gliner2-large-v1, and Qwen/Qwen3-Reranker-0.6B. Ambiguous requests below the 0.58 confidence threshold or 0.06 margin prompt clarification with candidate prices instead of guessing wrong SKUs.

### Order Lifecycle (Confirmed, Dispatched, Delivered) and WhatsApp Auto-Reply
Supports toggling live WhatsApp auto-reply across incoming messages, simulations, and DB-backed demo cases, followed by one-click human approval, dispatch updates with vehicle and ETA notes, and delivery receipts pushed back to the buyer on WhatsApp.

### SIE Guard and Customer Stockout Shield
Verifies every outgoing reply with Qwen/Qwen3Guard-Gen-4B plus policy rules that keep stockout and shortage alerts internal for the distributor owner and block false confirmations on credit-held or rejected orders.

### Guest Demo and Multi-Tenant Distributor Accounts (WhatsApp OTP)
Preserves the pre-seeded Guest Demo workspace untouched, while /login lets new distributors register with their name, business name, and WhatsApp number, receive a 6-digit OTP from the connected WhatsApp gateway, link their own WhatsApp session in /settings, and manage their own catalog in /ledger.

### Categorized WhatsApp Catalog Browser and Unlisted Item Guard
Buyers asking for a catalog receive a category-grouped overview and can reply with any category to browse items and prices. Unlisted items below the 0.25 confidence threshold clearly report unavailability instead of guessing unrelated SKUs.

### Date-Range Excel (.xlsx) Profit Reports and Owner WhatsApp Delivery
Exports multi-sheet .xlsx workbooks (Products Sold, Orders, Daily Summary, Weekly Summary, Monthly Summary) filtered by From and To date range with cost price, net profit, and margin percent, or sends the .xlsx report directly to the owner on WhatsApp from /summary.

### Installable PWA
Includes Web App Manifest, Service Worker, app icons, and a visible Install App button across desktop and mobile.

### Credit Holds and Buyer Payment Release
Enforces credit_limit minus outstanding_balance rules (held_credit status with rupee math explanation). Recording a payment in /ledger automatically reduces outstanding balance and unlocks eligible held orders.

### Purchase Bill Analyzer and Margin Estimator
Uploads supplier bills (PDF, photo, or pasted text) to auto-match SKUs, edit qty and unit cost inline, estimate gross margin, and increment catalog stock in one click.

### Demand-Driven Owner Alerts and EOD Digest
Tracks 7-day buyer demand velocity alongside low-stock SKUs to suggest reorder quantities and estimated procurement costs, with one-click WhatsApp EOD digest and alert dispatch.

### Tally and Excel-Ready CSV Exports
Exports approved orders and committed purchase bills as CSV.

### 7-Entry Pagination and Responsive Operator UI
Paginates 7 entries per page across /desk buyer threads, /summary inbound feed and top SKUs, and /ledger SKU catalog.

## Architecture

### whatsapp-gateway (NestJS plus @whiskeysockets/baileys)
Connects directly to WhatsApp Web via QR Code or 8-digit Pairing Code with automatic reconnects and remote JID resolution. Persists cryptographic WhatsApp session state inside the backend database while redacting private keys in inspection previews. Captures inbound text, voice notes, images, and PDFs and sends approved replies back to WhatsApp, protected by the WHATSAPP_ALLOWED_JIDS safe-mode allowlist.

### backend (Python FastAPI plus SIE and Gemini)
SIE provides audio transcription, embeddings, cross-encoder reranking, entity extraction, and safety guardrails. The Context Gatekeeper and multimodal vision layer handle thread routing and chit or bill vision with Pillow EXIF normalization. Dual storage runs on PostgreSQL plus pgvector via Docker Compose, or zero-config SQLite plus local cosine vectors out of the box with DEMO_FALLBACK_MODE supported when API keys are unset.

### frontend (Next.js App Router plus Tailwind CSS)
The Overview page has a full-bleed hero with live telemetry, a System Flow diagram, an interactive WhatsApp-to-Order preview workbench, a 6-case evaluation matrix, an auto-advancing 5-stage runtime pipeline, and operational safeguards. /desk is a 3-pane Command Center with paginated buyer threads, a Demo Scenarios runner, a Context Gatekeeper trace bar, Order Review and Raw JSON tabs, and a fulfillment confirmation dock. /summary is an operations cockpit with Owner WhatsApp EOD Digest, revenue and order-mix KPIs, telemetry bars, a paginated inbound feed, top requested SKUs, Pending Actions and Holds tabs, demand-driven stock and credit alerts, and Orders CSV export. /ledger is a workspace with Upload Purchase Bill and Estimate Cost, a paginated searchable SKU catalog, a buyer credit ledger with Record Payment settlement, and internal Stock and Demand Alerts. /settings handles WhatsApp linking, redacted DB Session Vault inspection, Auto-Reply toggle, Safe Mode allowlist, and Owner WhatsApp Alerts configuration.

### video (Remotion plus Playwright and Edge-TTS Demo Video Pipeline)
End-to-end automated video workflow from a narration script through voice generation, live browser captures across all 5 routes, to a rendered 1920 by 1080 demo video at 30 frames per second.

## Automated 6-Case Verification Suite

Both pytest and scripts/run_demo_cases.py verify these 6 end-to-end scenarios:

1. case1_hinglish_text: Messy Hinglish WhatsApp text to SKU match (MAG-70G-12, TATA-SALT-1KG) to pending_approval
2. case2_marathi_voice: Marathi .wav voice note to Whisper transcription to Marathi reply with SIE Guard PASS
3. case3_chit_photo: Handwritten kirana chit .png to Gemini Vision extraction to multi-SKU line totals
4. case4_unclear_ask: Ambiguous request below the 0.58 confidence threshold to a clarification prompt with SKU options and prices instead of guessing
5. case5_pdf_credit_hold: B2B .pdf PO exceeding available credit to held_credit with rupee math explanation
6. case6_context_followup: Follow-up edit versus fresh order to Context Gatekeeper CONTINUE_THREAD versus NEW_CHAT

## Quickstart

### 1. Environment and Optional PostgreSQL plus pgvector

cp .env.example .env
# Fill in SIE_API_KEY and GEMINI_API_KEY in .env
# Optional: DEMO_FALLBACK_MODE=true runs deterministic offline fallback when keys are unset
docker compose up -d postgres

Skip docker compose to use the zero-config SQLite plus local vector default in .env.example.

### 2. Start Python FastAPI Backend (http://localhost:8000)

cd backend
uv sync
uv run python -m app.db.seed
uv run uvicorn app.main:app --reload --port 8000

### 3. Start NestJS WhatsApp Gateway (http://localhost:3001)

cd whatsapp-gateway
npm install
npm run start:dev

### 4. Start Next.js Frontend (http://localhost:3000)

cd frontend
npm install
npm run dev

Open http://localhost:3000 for Overview, /desk for the Order Desk Command Center, /summary for Daily Summary, /ledger for Catalog, Credit and Purchase Bill Restock, and /settings to connect WhatsApp and configure Owner Alerts.

### 5. Run Automated Tests and Demo Suite

cd backend
DATABASE_URL="sqlite+aiosqlite:///./test_verify.db" uv run pytest tests/ -v
uv run python scripts/run_demo_cases.py

### 6. Start All Services Together

./start-dev.sh

## License

MIT - see LICENSE.
