# Kiro OrderDesk

Agentic B2B WhatsApp Distributor Copilot

Built for Infer-a-Thon (Superlinked x GeekRoom - Track 1: Agentic Businesses in India).
Superlinked has permission to republish this project as an example.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Backend: FastAPI](https://img.shields.io/badge/Backend-FastAPI-005571?logo=fastapi)](backend/)
[![Frontend: Next.js](https://img.shields.io/badge/Frontend-Next.js-000000?logo=nextdotjs)](frontend/)
[![Gateway: NestJS](https://img.shields.io/badge/Gateway-NestJS-E0234E?logo=nestjs)](whatsapp-gateway/)
[![Python](https://img.shields.io/badge/Python-3.11-blue?logo=python)](backend/)
[![Node.js](https://img.shields.io/badge/Node.js-18-green?logo=node.js)](whatsapp-gateway/)

## Overview

Kiro OrderDesk is an agentic B2B WhatsApp order desk for FMCG distributors. It converts unstructured WhatsApp orders - Hinglish texts, Marathi and Hindi voice notes, handwritten kirana chit photos, and PDF purchase orders - into verified, SKU-matched, credit-checked transactions with human-in-the-loop approval before any stock or ledger balance is committed.

The system runs a Context Gatekeeper Agent (`gemini-decision-1` with `pgvector`) that decides whether to continue an open thread or start a fresh chat. SIE (Superlinked Intelligence Engine) transcribes, extracts, embeds, and reranks messy item names into typed order JSON. It enforces stock and buyer credit-limit rules, holds money-committing orders for approval, validates every outgoing reply with SIE Guard, and sends confirmed replies back on WhatsApp in the buyer's language.

## Problem Statement

B2B FMCG distributor order desks run on manual rekeying. Sales operations staff read unstructured WhatsApp messages across four input formats and four languages, then retype orders into Tally or an ERP after checking stock and buyer credit by hand. Existing inventory and WhatsApp broadcast tools cannot parse free-form mixed-language orders, lack confidence-gated SKU matching, have no credit-rule holds, and provide no thread context gating. The result is slow throughput, mis-picks, credit leakage, and no audit trail.

## Solution

Kiro OrderDesk automates the full order lifecycle on WhatsApp:

1. Ingestion of text, voice notes, chit photos, and PDF purchase orders in English, Hinglish, Hindi, and Marathi.
2. Multimodal extraction and entity resolution into structured order JSON.
3. Context-aware thread routing (continue vs. new chat) to prevent stale order leakage.
4. Confidence-gated SKU matching with clarification prompts instead of guessing.
5. Credit-limit enforcement with held-credit status and rupee math explanation.
6. Human-in-the-loop approval before stock or ledger commits.
7. Outgoing reply validation with SIE Guard and internal-only stockout alerts.
8. Order lifecycle management: Confirmed, Dispatched, Delivered with WhatsApp auto-reply.
9. Multi-tenant distributor accounts with WhatsApp OTP and per-user catalog setup.
10. Date-range Excel profit reporting and owner WhatsApp delivery.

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

## System Architecture Diagram

```text
                           WhatsApp Web / Baileys Gateway (NestJS, port 3001)
                                              |
        +-------------------------------------+-------------------------------------+
        |                                         |                                         |
   QR / Pairing                           whatsapp_auth_sessions                    WHATSAPP_ALLOWED_JIDS
   Code Linking                          (PostgreSQL + pgvector)                 (safe-mode allowlist)
        |                                         |                                         |
        +-------------------------------------+-------------------------------------+
                                              |
                                      Inbound: text, .ogg/.wav, .jpg/.png, .pdf
                                              |
                                              v
                                  +-------------------------------+
                                  |   Python FastAPI Backend      |  port 8000
                                  |   (async SQLAlchemy / aiosqlite)|
                                  +-------------------------------+
                                              |
        +-----------------------+-------------+-------------+-----------------------+
        |                       |             |             |                       |
   Context Gatekeeper      SIE Pipeline   Gemini Vision   Order Agent Services   Credit / Excel
   (gemini-decision-1)     (Whisper,      (Flash/Pro)     (auth, daily, bills)   (ledger, reports)
   + pgvector              Embeddings,    + Pillow EXIF                            (payment, held_credit)
   thread routing          Reranking,     normalization                           + CSV / .xlsx export
   CONTINUE vs NEW_CHAT    Entity, Guard  for chit/bill                            human approval dock
                                          extraction                                dispatch / delivery
        |                       |             |             |                       |
        +-----------------------+-------------+-------------+-----------------------+
                                              |
                                      Outbound: multilingual replies on WhatsApp
                                              |
                                              v
                                  +-------------------------------+
                                  |   Next.js Frontend (port 3000) |
                                  |   App Router + Tailwind CSS   |
                                  |   /  /desk  /summary  /ledger |
                                  |   /settings  /login           |
                                  +-------------------------------+
                                              |
                                      PWA: Manifest + Service Worker + Install button
```

## Tech Stack

| Layer | Technology |
|---|---|
| Backend API | Python FastAPI, async SQLAlchemy, aiosqlite |
| Vector / RAG | Superlinked SIE, pgvector, Qwen3-Embedding-4B |
| Reranking | Qwen3-Reranker-0.6B |
| Entity Extraction | fastino/gliner2-large-v1 |
| Safety / Guardrails | Qwen3Guard-Gen-4B |
| Transcription | openai/whisper-large-v3-turbo |
| LLM / Vision | Gemini decision-1, gemini-3.5-flash, gemini-2.5-pro |
| WhatsApp Gateway | NestJS, @whiskeysockets/baileys ^7.1.1 |
| Session Storage | PostgreSQL + pgvector (Docker), SQLite fallback |
| Frontend | Next.js App Router, Tailwind CSS |
| Charts / Telemetry | Recharts, Vanta.js |
| PWA | Web App Manifest, Service Worker |
| Demo Video | Remotion, Playwright, Edge-TTS |
| Testing | pytest, scripts/run_demo_cases.py |

## What Already Exists and What Kiro OrderDesk Handles Better

| Existing Product | What It Handles | What Kiro OrderDesk Solves That It Does Not |
|---|---|---|
| Zoho Inventory / TallyPrime | Clean structured invoices, GST ledger, stock accounting | Expects manual data entry; cannot parse Hinglish texts, Marathi voice notes, or photos of scratched kirana chits |
| Interakt / Wati / Bikayi | Template WhatsApp broadcasts and rigid button-menu catalogues | Breaks on free-form mixed-language orders, lacks confidence-gated SKU matching, credit-rule holds, and thread context gating |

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

## License

MIT - see LICENSE.
