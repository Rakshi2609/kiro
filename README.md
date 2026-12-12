# Kiro OrderDesk

Agentic B2B WhatsApp Distributor Copilot

Digitizing unstructured WhatsApp orders into verified, SKU-matched, credit-checked transactions for FMCG distributors and kirana retailers across India.

Built for Infer-a-Thon (Superlinked x GeekRoom - Track 1: Agentic Businesses in India).
Superlinked has permission to republish this project as an example.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Backend: FastAPI](https://img.shields.io/badge/Backend-FastAPI-005571?logo=fastapi)](backend/)
[![Frontend: Next.js](https://img.shields.io/badge/Frontend-Next.js-000000?logo=nextdotjs)](frontend/)
[![Gateway: NestJS](https://img.shields.io/badge/Gateway-NestJS-E0234E?logo=nestjs)](whatsapp-gateway/)
[![Python](https://img.shields.io/badge/Python-3.11-blue?logo=python)](backend/)
[![Node.js](https://img.shields.io/badge/Node.js-18-green?logo=node.js)](whatsapp-gateway/)

## The Mission

Millions of kirana shops and small FMCG distributors across India still run their order desks on paper chits, voice notes, and manual rekeying into Tally or Excel. Sales operations staff read Hinglish texts, Marathi and Hindi voice notes, handwritten purchase-order photos, and PDF bills on WhatsApp, then type everything by hand after checking stock and buyer credit over the phone. The process is slow, error-prone, and excludes small retailers from formal credit and inventory systems.

Kiro OrderDesk closes that gap. It is an agentic B2B WhatsApp order desk that converts unstructured WhatsApp commerce into verified, structured transactions with human-in-the-loop approval before any stock or ledger balance is committed. Distributors get a Tally-ready back office; kirana buyers get a reliable ordering channel they already use every day.

## What Kiro OrderDesk Does

- **Ingests unstructured orders** across four formats - text, voice notes, handwritten chit photos, and PDF purchase orders - in English, Hinglish, Hindi, and Marathi.
- **Resolves messy SKUs** using embedding, reranking, and entity extraction, with fuzzy typo recall and confidence-gated clarification instead of guessing.
- **Enforces credit rules** in real time (`credit_limit - outstanding_balance`), holds money-committing orders for approval, and releases them on payment.
- **Routes conversation context** with a Context Gatekeeper Agent so follow-up edits continue the right thread and stale orders never leak.
- **Guards every outbound reply** with SIE Guard so stockout alerts stay internal and false confirmations are blocked.
- **Runs the full order lifecycle** - Confirmed, Dispatched, Delivered - with WhatsApp auto-reply and delivery receipts pushed back to the buyer.
- **Supports multi-tenant distributors** with WhatsApp OTP registration, per-user catalogs, and isolated Guest Demo workspaces.
- **Exports Tally-ready CSV and date-range Excel profit reports**, deliverable to the owner on WhatsApp.

## Social Impact

Kiro OrderDesk is built for the last mile of Indian B2B commerce:

- **For FMCG distributors:** Removes manual rekeying, reduces mis-picks, stops credit leakage, and gives a real-time view of stock, credit, and demand.
- **For kirana and small retailers:** Lets them order by WhatsApp in their own language and format, with confirmation and delivery tracking they can trust.
- **For financial inclusion:** Credit-limit enforcement and payment-linked order release bring informal bookkeeping into a structured, auditable system.
- **For the distributor owner:** Demand-driven alerts, EOD digests, and date-range profit reports replace guesswork with data-backed purchasing.

## Live Screenshots

### Overview (`/`)
![Overview Landing Page](docs/screenshots/overview.png)

### Order Desk Command Center (`/desk`)
![Order Desk 3-Pane Workspace](docs/screenshots/desk.png)

### Daily Summary and EOD Operations (`/summary`)
![Daily Summary Dashboard](docs/screenshots/summary.png)

### Catalog, Credit, and Purchase Bill Restock (`/ledger`)
![Catalog, Credit Ledger and Restock](docs/screenshots/ledger.png)

### WhatsApp Connect and Owner Alerts (`/settings`)
![WhatsApp Settings and Owner Alerts](docs/screenshots/settings.png)

## System Architecture

```text
                    WhatsApp Web / Baileys Gateway (NestJS, port 3001)
                                   |
        +--------------------------+--------------------------+
        |                          |                          |
  QR / Pairing           whatsapp_auth_sessions      WHATSAPP_ALLOWED_JIDS
  Code Linking           (PostgreSQL + pgvector)      (safe-mode allowlist)
        |                          |                          |
        +--------------------------+--------------------------+
                                   |
                         Inbound: text, .ogg/.wav, .jpg/.png, .pdf
                                   |
                                   v
                    +-----------------------------------+
                    |   Python FastAPI Backend          |  port 8000
                    |   (async SQLAlchemy / aiosqlite)  |
                    +-----------------------------------+
                                   |
        +------------+-------------+-------------+------------+------------+
        |            |             |             |            |            |
 Context          SIE Pipeline   Gemini Vision   Order Agent  Credit /   Excel
 Gatekeeper       (Whisper,      (Flash/Pro)     Services     Excel      Export
 (gemini-decision-  Embeddings,   + Pillow EXIF   (auth, daily, (ledger,   (orders.csv,
 1) + pgvector     Reranking,    normalization   bills, match) reports)  purchase-bills.csv)
 thread routing   Entity, Guard  for chit/bill   purchase    payment,   reports.xlsx
 CONTINUE vs      extraction     extraction      bills       held_credit
 NEW_CHAT                                                  unlock
                                                           on payment
        |            |             |             |            |            |
        +------------+-------------+-------------+------------+------------+
                                   |
                         Outbound: multilingual replies on WhatsApp
                                   |
                                   v
                    +-----------------------------------+
                    |   Next.js Frontend (port 3000)    |
                    |   App Router + Tailwind CSS       |
                    |   /  /desk  /summary  /ledger     |
                    |   /settings  /login               |
                    +-----------------------------------+
                                   |
                         PWA: Manifest + Service Worker + Install button
```

### Component Breakdown

**whatsapp-gateway (NestJS + @whiskeysockets/baileys)**
- Connects to WhatsApp Web via QR Code or 8-digit Pairing Code (Linked Devices).
- Automatic `515` restartRequired reconnects and `@lid` / `remoteJidAlt` resolution.
- Persists cryptographic WhatsApp session state (`creds` + Signal keys via `BufferJSON`) inside `whatsapp_auth_sessions`.
- Redacts private keys in DB Session Vault inspection previews.
- Captures inbound text, voice notes, images, and PDFs; sends approved multilingual replies back to WhatsApp.
- Protected by `WHATSAPP_ALLOWED_JIDS` safe-mode allowlist.

**backend (Python FastAPI + SIE + Gemini)**
- SIE pipeline: transcription via `openai/whisper-large-v3-turbo`, embeddings via `Qwen/Qwen3-Embedding-4B`, cross-encoder reranking via `Qwen/Qwen3-Reranker-0.6B`, entity extraction via `fastino/gliner2-large-v1`, safety guardrails via `Qwen/Qwen3Guard-Gen-4B`.
- Context Gatekeeper: `gemini-decision-1` (fallback `gemini-3.5-flash-lite`) for thread routing; `gemini-3.5-flash` / `gemini-2.5-pro` plus Pillow EXIF normalization for chit and bill vision.
- Dual storage: PostgreSQL + `pgvector` via Docker Compose, or zero-config SQLite + local cosine vectors out of the box (`DEMO_FALLBACK_MODE=true` when API keys are unset).
- Services: auth, order agent, context gatekeeper, daily summary, excel export, gemini client, purchase bills, SIE client, SKU matcher.

**frontend (Next.js App Router + Tailwind CSS)**
- `/` Overview: Vanta.js Waves hero, live telemetry, System Flow diagram, WhatsApp-to-Order preview workbench, 6-case evaluation matrix, 5-stage runtime pipeline.
- `/desk` Order Desk: 3-pane Command Center, paginated buyer threads, Demo Scenarios runner, Context Gatekeeper trace bar, Order Review and Raw JSON tabs, fulfillment dock.
- `/summary` Daily Summary: Owner WhatsApp EOD Digest, revenue and order-mix KPIs, telemetry bars, paginated inbound feed, top SKUs, Pending Actions and Holds, stock and credit alerts, Orders CSV export.
- `/ledger` Catalog Credit Restock: Upload Purchase Bill and Estimate Cost, paginated searchable SKU catalog, buyer credit ledger with Record Payment, Stock and Demand Alerts.
- `/settings` WhatsApp Connect Owner Alerts: QR and Pairing Code linking, redacted DB Session Vault, Auto-Reply toggle, Safe Mode allowlist, Owner WhatsApp Alerts.
- `/login` Multi-tenant distributor registration.

**video (Remotion + Playwright + Edge-TTS)**
- Automated demo video pipeline: `scenes.json` narration script to voice generation, live browser captures across all 5 routes, to Remotion render of `kiro-orderdesk-demo.mp4` (1920x1080 @ 30fps).

## Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| Backend API | Python FastAPI, async SQLAlchemy, aiosqlite | REST API and business logic |
| Vector / RAG | Superlinked SIE, pgvector, Qwen3-Embedding-4B | Semantic search and context gating |
| Reranking | Qwen3-Reranker-0.6B | Precision SKU matching |
| Entity Extraction | fastino/gliner2-large-v1 | Named entity recognition from messy text |
| Safety / Guardrails | Qwen3Guard-Gen-4B | Outbound reply validation |
| Transcription | openai/whisper-large-v3-turbo | Voice note to text |
| LLM / Vision | Gemini decision-1, gemini-3.5-flash, gemini-2.5-pro | Thread routing, chit and bill vision |
| WhatsApp Gateway | NestJS, @whiskeysockets/baileys ^7.1.1 | WhatsApp Web connection and messaging |
| Session Storage | PostgreSQL + pgvector (Docker), SQLite fallback | Persistent sessions and vector data |
| Frontend | Next.js App Router, Tailwind CSS | Operator UI and PWA |
| Charts / Telemetry | Recharts, Vanta.js | KPIs and live overview |
| PWA | Web App Manifest, Service Worker | Installable offline-capable app |
| Demo Video | Remotion, Playwright, Edge-TTS | Automated demo rendering |
| Testing | pytest, scripts/run_demo_cases.py | End-to-end verification |

## Key Features and Safeguards

### Multimodal and Multilingual Ingestion (4 Formats, 4 Languages)
Processes WhatsApp text, voice notes (`.ogg`/`.wav` via GStreamer/ffmpeg to 16 kHz mono WAV for Whisper), handwritten chit photos (EXIF-normalized via Pillow plus Gemini Flash/Pro vision), and PDF purchase orders (`pypdf`) across English, Hinglish, Hindi, and Marathi.

### Context Gatekeeper Agent (`gemini-decision-1`)
Evaluates each inbound message against open thread summaries and vector similarity to decide `CONTINUE_THREAD` (follow-up edits) versus `NEW_CHAT`, preventing stale order leakage.

### 108-SKU Catalog, SIE Reranking, and No-Guessing Threshold
Seeds 108 priced Indian FMCG SKUs aligned with Qwen/Qwen3-Embedding-4B document vectors, combined with fuzzy typo and pack recall (for example `aanta` to `atta`), `fastino/gliner2-large-v1`, and `Qwen/Qwen3-Reranker-0.6B`. Ambiguous requests below the `0.58` confidence threshold or `0.06` margin prompt clarification with candidate prices and SKU options instead of guessing wrong SKUs.

### Order Lifecycle (Confirmed, Dispatched, Delivered) and WhatsApp Auto-Reply
Supports toggling live WhatsApp auto-reply (`app_settings.auto_reply_whatsapp`) across incoming messages, simulations, and DB-backed demo cases, followed by one-click human approval (`Confirm Order`), dispatch updates with vehicle and ETA notes (`Confirm Dispatch`), and delivery receipts (`Mark Delivered`) pushed back to the buyer on WhatsApp.

### SIE Guard and Customer Stockout Shield
Verifies every outgoing reply with `Qwen/Qwen3Guard-Gen-4B` plus policy rules that keep stockout and shortage alerts internal for the distributor owner and block false confirmations on credit-held or rejected orders.

### Guest Demo and Multi-Tenant Distributor Accounts (WhatsApp OTP)
Preserves the pre-seeded Guest Demo workspace untouched (`owner_user_id = NULL`). The `/login` route lets new distributors register with name, business name, and WhatsApp number, receive a 6-digit OTP from the connected WhatsApp gateway, link their own WhatsApp session in `/settings`, and manage their own catalog in `/ledger` (add products, edit sell prices, delete, or load a starter catalog).

### Categorized WhatsApp Catalog Browser and Unlisted Item Guard
Buyers requesting a catalog receive a category-grouped overview and can reply with any category (for example `Biscuits`, `Instant Noodles`) to browse items and prices. Unlisted items below the `0.25` confidence threshold clearly report unavailability instead of guessing unrelated SKUs.

### Date-Range Excel (`.xlsx`) Profit Reports and Owner WhatsApp Delivery
Exports multi-sheet `.xlsx` workbooks (`Products Sold`, `Orders`, `Daily Summary`, `Weekly Summary`, `Monthly Summary`) filtered by `From` and `To` date range with cost price, net profit, and margin percent, or sends the `.xlsx` report directly to the owner on WhatsApp from `/summary`.

### Installable PWA
Includes Web App Manifest (`manifest.webmanifest`), Service Worker (`sw.js`), app icons, and a visible Install App button across desktop and mobile.

### Credit Holds and Buyer Payment Release
Enforces `credit_limit - outstanding_balance` rules (`held_credit` status with rupee math explanation). Recording a payment in `/ledger` (`POST /api/v1/customers/{id}/payment`) automatically reduces outstanding balance and unlocks eligible held orders.

### Purchase Bill Analyzer and Margin Estimator
Uploads supplier bills (PDF, photo, or pasted text) to auto-match SKUs, edit qty and unit cost inline, estimate gross margin, and increment catalog stock in one click.

### Demand-Driven Owner Alerts and EOD Digest
Tracks 7-day buyer demand velocity alongside low-stock SKUs to suggest reorder quantities and estimated procurement costs, with one-click WhatsApp EOD digest and alert dispatch.

### Tally and Excel-Ready CSV Exports
Exports approved orders (`/api/v1/export/orders.csv`) and committed purchase bills (`/api/v1/export/purchase-bills.csv`).

### 7-Entry Pagination and Responsive Operator UI
Paginates 7 entries per page across `/desk` buyer threads, `/summary` inbound feed and top SKUs, and `/ledger` SKU catalog.

## Data Model

| Table | Key Fields |
|---|---|
| `whatsapp_auth_sessions` | Cryptographic WhatsApp session state (`creds` + Signal keys via `BufferJSON`), private keys redacted in previews |
| `customers` | Buyer profile, credit limit, outstanding balance, `held_credit` status |
| `catalog` | 108 seeded FMCG SKUs with sell price, cost price, unit, category, stock quantity |
| `orders` | Order header with status (`pending_approval`, `confirmed`, `dispatched`, `delivered`, `rejected`, `held_credit`), buyer, total, currency, rupee math |
| `order_lines` | Line items with matched SKU, qty, unit cost, sell price, line total |
| `payments` | Payment records reducing outstanding balance and unlocking held orders |
| `purchase_bills` | Supplier bills with auto-matched SKUs, inline qty/unit cost edits, gross margin estimate |
| `app_settings` | Per-tenant settings including `auto_reply_whatsapp`, Safe Mode allowlist, owner alerts |

## API Reference

### Authentication
- `POST /api/v1/auth/register` - distributor registration with WhatsApp OTP
- `POST /api/v1/auth/verify-otp` - verify 6-digit OTP and create session

### Orders
- `POST /api/v1/orders` - ingest WhatsApp order into typed order JSON
- `POST /api/v1/orders/{id}/confirm` - human approval to confirm order
- `POST /api/v1/orders/{id}/dispatch` - confirm dispatch with vehicle and ETA
- `POST /api/v1/orders/{id}/deliver` - mark delivered
- `GET /api/v1/orders` - paginated order list (7 per page)

### Customers and Credit
- `GET /api/v1/customers` - buyer credit ledger
- `POST /api/v1/customers/{id}/payment` - record payment, reduce outstanding, unlock held orders
- `GET /api/v1/customers/{id}/held-orders` - credit-held orders eligible for release

### Catalog
- `GET /api/v1/catalog` - paginated searchable SKU catalog (7 per page)
- `POST /api/v1/catalog` - add product
- `PUT /api/v1/catalog/{id}` - edit sell price
- `DELETE /api/v1/catalog/{id}` - delete product

### Purchase Bills
- `POST /api/v1/purchase-bills` - upload and analyze supplier bill
- `POST /api/v1/purchase-bills/{id}/match` - auto-match SKUs
- `POST /api/v1/purchase-bills/{id}/stock` - increment catalog stock

### Exports
- `GET /api/v1/export/orders.csv` - approved orders CSV
- `GET /api/v1/export/purchase-bills.csv` - committed purchase bills CSV
- `GET /api/v1/export/reports.xlsx` - date-range multi-sheet Excel profit report

### WhatsApp Gateway
- `POST /api/v1/whatsapp/connect` - QR Code or pairing code linking
- `POST /api/v1/whatsapp/session` - DB Session Vault inspection (redacted)
- `POST /api/v1/whatsapp/settings` - Safe Mode allowlist, Auto-Reply toggle, Owner Alerts

## Automated 6-Case Verification Suite

Both `pytest` and `scripts/run_demo_cases.py` verify these 6 end-to-end scenarios:

1. `case1_hinglish_text` - Messy Hinglish WhatsApp text to SKU match (`MAG-70G-12`, `TATA-SALT-1KG`) to `pending_approval`
2. `case2_marathi_voice` - Marathi `.wav` voice note to Whisper transcription to Marathi reply with `SIE Guard PASS`
3. `case3_chit_photo` - Handwritten kirana chit `.png` to Gemini Vision extraction to multi-SKU line totals
4. `case4_unclear_ask` - Ambiguous request below the `0.58` confidence threshold to a clarification prompt with SKU options and prices instead of guessing
5. `case5_pdf_credit_hold` - B2B `.pdf` PO exceeding available credit to `held_credit` with rupee math explanation
6. `case6_context_followup` - Follow-up edit versus fresh order to Context Gatekeeper `CONTINUE_THREAD` versus `NEW_CHAT`

## Quickstart

### Prerequisites
- Python 3.11 with `uv`
- Node.js 18 with `npm`
- Docker (optional, for PostgreSQL + pgvector)

### 1. Environment and Optional PostgreSQL plus pgvector

cp .env.example .env
# Fill in SIE_API_KEY and GEMINI_API_KEY in .env
# Optional: DEMO_FALLBACK_MODE=true runs deterministic offline fallback when keys are unset
docker compose up -d postgres

Skip `docker compose` to use the zero-config SQLite plus local vector default in `.env.example`.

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

Open `http://localhost:3000` for Overview, `/desk` for the Order Desk Command Center, `/summary` for Daily Summary, `/ledger` for Catalog, Credit and Purchase Bill Restock, and `/settings` to connect WhatsApp and configure Owner Alerts.

### 5. Run Automated Tests and Demo Suite

cd backend
DATABASE_URL="sqlite+aiosqlite:///./test_verify.db" uv run pytest tests/ -v
uv run python scripts/run_demo_cases.py

### 6. Start All Services Together

./start-dev.sh

## Project Structure

```
kiro/
├── backend/                 # Python FastAPI + SIE + Gemini
│   ├── app/
│   │   ├── api/routes.py
│   │   ├── core/config.py
│   │   ├── db/database.py
│   │   ├── db/models.py
│   │   ├── db/seed.py
│   │   ├── main.py
│   │   └── services/
│   ├── scripts/run_demo_cases.py
│   └── tests/
├── frontend/                # Next.js App Router + Tailwind CSS
│   ├── src/app/
│   └── public/
├── whatsapp-gateway/        # NestJS + Baileys WhatsApp gateway
│   └── src/
├── video/                   # Remotion + Playwright + Edge-TTS demo pipeline
│   ├── generate_voice.mjs
│   ├── record_ui.mjs
│   ├── scenes.json
│   └── studio/
├── docs/screenshots/        # Live route screenshots
├── .env.example
├── docker-compose.yml
├── start-dev.sh
└── LICENSE
```

## Security and Safeguards

- WhatsApp session private keys are redacted in DB Session Vault inspection previews.
- Outgoing replies validated by `Qwen/Qwen3Guard-Gen-4B` before delivery.
- `WHATSAPP_ALLOWED_JIDS` safe-mode allowlist restricts outbound messaging.
- Stockout and shortage alerts kept internal to the distributor owner.
- Credit-held and rejected orders are blocked from false confirmation.
- Multi-tenant isolation via `owner_user_id` with Guest Demo preserved untouched.
- Unlisted items below the `0.25` confidence threshold report unavailability instead of guessing.

## Contributing

Contributions are welcome. Please open an issue to discuss proposed changes, then submit a pull request. All pull requests must pass the automated 6-case verification suite and maintain multi-tenant data isolation.

## License

MIT - see LICENSE.
