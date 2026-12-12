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

Millions of kirana shops and small FMCG distributors across India still run their order desks on paper chits, voice notes, and manual rekeying into Tally or Excel. Sales operations staff read Hinglish texts, Marathi and Hindi voice notes, handwritten purchase-order photos, and PDF bills on WhatsApp, then type everything by hand after checking stock and buyer credit over the phone. The process is slow, error-prone, and excludes small retailers from formal credit and inventory systems. Kiro OrderDesk closes that gap. It is an agentic B2B WhatsApp order desk that converts unstructured WhatsApp commerce into verified, structured transactions with human-in-the-loop approval before any stock or ledger balance is committed. Distributors get a Tally-ready back office while kirana buyers get a reliable ordering channel they already use every day in their own language.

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

### Architecture Components

The whatsapp-gateway is built with NestJS and the @whiskeysockets/baileys library. It connects directly to WhatsApp Web through a QR Code or an 8-digit Pairing Code using Linked Devices. The gateway handles automatic restartRequired reconnects and resolves remote JID identifiers. Cryptographic WhatsApp session state, including credentials and Signal keys stored through BufferJSON, persists inside the backend database in the whatsapp_auth_sessions table while private keys are redacted in inspection previews. Inbound text, voice notes, images, and PDFs are captured and approved multilingual replies are sent back to WhatsApp through the WHATSAPP_ALLOWED_JIDS safe-mode allowlist.

The backend runs on Python FastAPI with async SQLAlchemy and aiosqlite. The SIE pipeline provides audio transcription through openai/whisper-large-v3-turbo, embeddings through Qwen/Qwen3-Embedding-4B, cross-encoder reranking through Qwen/Qwen3-Reranker-0.6B, entity extraction through fastino/gliner2-large-v1, and safety guardrails through Qwen/Qwen3Guard-Gen-4B. The Context Gatekeeper uses gemini-decision-1 with a gemini-3.5-flash-lite fallback for thread routing, and gemini-3.5-flash together with gemini-2.5-pro plus Pillow EXIF normalization handles chit and bill vision. Dual storage supports PostgreSQL with pgvector through Docker Compose or zero-config SQLite with local cosine vectors out of the box. DEMO_FALLBACK_MODE=true enables deterministic offline fallback when API keys are unset, and AUTO_SEED_DEMO_DATA=false keeps live WhatsApp workspaces clean while still seeding the 108-SKU catalog.

The frontend is built with Next.js App Router and Tailwind CSS. The Overview page displays a Vanta.js Waves hero with live telemetry, a System Flow diagram, an interactive WhatsApp-to-Order preview workbench, a 6-case evaluation matrix, and an auto-advancing 5-stage runtime pipeline. The Order Desk is a 3-pane Command Center with paginated buyer threads, a Demo Scenarios runner, a Context Gatekeeper trace bar, Order Review and Raw JSON tabs, and a fulfillment confirmation dock. The Daily Summary page is an operations cockpit with an Owner WhatsApp EOD Digest, revenue and order-mix KPIs, telemetry bars, a paginated inbound feed, top requested SKUs, Pending Actions and Holds tabs, demand-driven stock and credit alerts, and Orders CSV export. The ledger page provides Upload Purchase Bill and Estimate Cost, a paginated searchable SKU catalog, a buyer credit ledger with Record Payment settlement, and internal Stock and Demand Alerts. The settings page handles WhatsApp linking, redacted DB Session Vault inspection, an Auto-Reply toggle, Safe Mode allowlist, and Owner WhatsApp Alerts configuration.

The video pipeline uses Remotion, Playwright, and Edge-TTS. It converts a scenes.json narration script into voice audio, subtitles, and timeline data, captures live browser footage across all five routes, and renders a 1920 by 1080 demo video at 30 frames per second.

## Technical Foundation

The system processes unstructured WhatsApp orders across four formats and four languages. It handles WhatsApp text, voice notes converted through GStreamer and ffmpeg to 16 kHz mono WAV for Whisper transcription, handwritten chit photos normalized through Pillow and analyzed with Gemini Flash or Pro vision, and PDF purchase orders parsed with pypdf. Supported languages include English, Hinglish, Hindi, and Marathi.

A Context Gatekeeper Agent evaluates each inbound message against open thread summaries and vector similarity to decide whether to continue an existing thread or start a fresh chat. This prevents stale order leakage when buyers send follow-up edits such as changing a quantity. The catalog contains 108 priced Indian FMCG SKUs aligned with Qwen/Qwen3-Embedding-4B document vectors. The system combines fuzzy typo and pack recall, entity extraction, and cross-encoder reranking to resolve messy item names. Ambiguous requests below the 0.58 confidence threshold or 0.06 margin trigger clarification prompts with candidate prices and SKU options instead of guessing wrong items.

Every outgoing reply passes through Qwen/Qwen3Guard-Gen-4B plus policy rules. Stockout and shortage alerts remain internal to the distributor owner, and false confirmations on credit-held or rejected orders are blocked. Credit limits are enforced through credit_limit minus outstanding_balance logic with held_credit status and rupee math explanations. Recording a payment automatically reduces outstanding balance and unlocks eligible held orders.

## Key Features

Multimodal and multilingual ingestion lets distributors receive orders in whatever format buyers prefer, whether that is a quick text, a voice note recorded on the way to the market, a photo of a handwritten chit, or a PDF purchase order. The no-guessing threshold ensures that ambiguous requests never result in incorrect shipments. Instead, the system asks for clarification with candidate SKUs and prices.

The order lifecycle moves from Confirmed to Dispatched to Delivered with human approval at each money-committing step. WhatsApp auto-reply can be toggled across incoming messages, simulations, and database-backed demo cases. Dispatch updates include vehicle and ETA notes, and delivery receipts are pushed back to buyers on WhatsApp.

Multi-tenant distributor accounts are created through WhatsApp OTP verification. New distributors register with their name, business name, and WhatsApp number, receive a 6-digit OTP from the connected gateway, link their own WhatsApp session in settings, and manage their own catalog in the ledger. A pre-seeded Guest Demo workspace remains untouched for demonstration purposes.

The categorized WhatsApp catalog browser sends buyers a category-grouped overview when they request a catalog. Buyers can reply with any category such as Biscuits or Instant Noodles to browse items and prices. Unlisted items below the 0.25 confidence threshold clearly report unavailability instead of guessing unrelated SKUs.

Date-range Excel reports generate multi-sheet workbooks covering Products Sold, Orders, Daily Summary, Weekly Summary, and Monthly Summary. These are filtered by From and To date ranges and include cost price, net profit, and margin percent. Reports can be sent directly to the owner on WhatsApp from the summary page.

The installable PWA includes a Web App Manifest, Service Worker, app icons, and a visible Install App button across desktop and mobile. Tally-ready CSV exports are available for approved orders and committed purchase bills. Seven-entry pagination keeps the operator UI responsive across buyer threads, inbound feeds, and the SKU catalog.

## Data Model

The whatsapp_auth_sessions table stores cryptographic WhatsApp session state including credentials and Signal keys through BufferJSON, with private keys redacted in previews. The customers table tracks buyer profiles, credit limits, outstanding balances, and held_credit status. The catalog contains 108 seeded FMCG SKUs with sell price, cost price, unit, category, and stock quantity. Orders carry headers with status values including pending_approval, confirmed, dispatched, delivered, rejected, and held_credit, along with buyer, total, currency, and rupee math. Order lines hold matched SKUs, quantities, unit costs, sell prices, and line totals. Payment records reduce outstanding balances and unlock held orders. Purchase bills store supplier bills with auto-matched SKUs, inline quantity and unit cost edits, and gross margin estimates. App settings manage per-tenant configuration including auto-reply, Safe Mode allowlist, and owner alerts.

## API Reference

The backend exposes REST endpoints for authentication, order management, customer credit, catalog administration, purchase bills, exports, and WhatsApp gateway configuration. Authentication handles distributor registration with WhatsApp OTP and 6-digit OTP verification. Order endpoints ingest WhatsApp messages into typed order JSON and support confirm, dispatch, and deliver actions. Customer endpoints manage the credit ledger, payment recording, and held order release. Catalog endpoints support product creation, price editing, and deletion. Purchase bill endpoints handle uploads, SKU matching, and stock incrementing. Export endpoints serve orders CSV, purchase bills CSV, and date-range Excel profit reports. WhatsApp gateway endpoints manage QR and pairing code linking, session vault inspection, and settings for safe mode, auto-reply, and owner alerts.

## Automated 6-Case Verification Suite

Both pytest and scripts/run_demo_cases.py verify six end-to-end scenarios. The first case processes messy Hinglish WhatsApp text into SKU matches for MAG-70G-12 and TATA-SALT-1KG and moves to pending_approval. The second case transcribes a Marathi voice note through Whisper and replies in Marathi with SIE Guard PASS. The third case extracts multiple SKU line totals from a handwritten kirana chit photo using Gemini Vision. The fourth case handles an ambiguous request below the 0.58 confidence threshold by asking for clarification with SKU options and prices instead of guessing. The fifth case places a PDF purchase order that exceeds available credit and returns held_credit with rupee math explanation. The sixth case distinguishes follow-up edits from fresh orders through Context Gatekeeper CONTINUE_THREAD versus NEW_CHAT decisions.

## Quickstart

### Prerequisites

Python 3.11 with uv, Node.js 18 with npm, and Docker optional for PostgreSQL plus pgvector.

### Step 1 Environment and Optional PostgreSQL plus pgvector

Copy .env.example to .env. Fill in SIE_API_KEY and GEMINI_API_KEY in .env. Optional DEMO_FALLBACK_MODE=true runs deterministic offline fallback when keys are unset. Run docker compose up -d postgres. Skip docker compose to use the zero-config SQLite plus local vector default in .env.example.

### Step 2 Start Python FastAPI Backend

Change to the backend directory. Run uv sync. Run uv run python -m app.db.seed. Run uv run uvicorn app.main:app --reload --port 8000. The backend runs on port 8000.

### Step 3 Start NestJS WhatsApp Gateway

Change to the whatsapp-gateway directory. Run npm install. Run npm run start:dev. The gateway runs on port 3001.

### Step 4 Start Next.js Frontend

Change to the frontend directory. Run npm install. Run npm run dev. The frontend runs on port 3000. Open http://localhost:3000 for Overview, /desk for the Order Desk Command Center, /summary for Daily Summary, /ledger for Catalog, Credit and Purchase Bill Restock, and /settings to connect WhatsApp and configure Owner Alerts.

### Step 5 Run Automated Tests and Demo Suite

Change to the backend directory. Run DATABASE_URL="sqlite+aiosqlite:///./test_verify.db" uv run pytest tests/ -v. Run uv run python scripts/run_demo_cases.py.

### Step 6 Start All Services Together

Run ./start-dev.sh to launch all services at once.

## Project Structure

The kiro repository contains backend for Python FastAPI plus SIE and Gemini, frontend for Next.js App Router plus Tailwind CSS, whatsapp-gateway for NestJS plus Baileys, video for Remotion plus Playwright plus Edge-TTS demo pipeline, docs for screenshots, dotenv example, docker compose, start-dev script, and license.

## Security and Safeguards

WhatsApp session private keys are redacted in DB Session Vault inspection previews. Outgoing replies are validated by Qwen/Qwen3Guard-Gen-4B before delivery. The WHATSAPP_ALLOWED_JIDS safe-mode allowlist restricts outbound messaging. Stockout and shortage alerts stay internal to the distributor owner. Credit-held and rejected orders are blocked from false confirmation. Multi-tenant isolation uses owner_user_id with the Guest Demo preserved untouched. Unlisted items below the 0.25 confidence threshold report unavailability instead of guessing.

## Social Impact

Kiro OrderDesk is built for the last mile of Indian B2B commerce. For FMCG distributors, it removes manual rekeying, reduces mis-picks, stops credit leakage, and gives a real-time view of stock, credit, and demand. For kirana and small retailers, it lets them order by WhatsApp in their own language and format with confirmation and delivery tracking they can trust. For financial inclusion, credit-limit enforcement and payment-linked order release bring informal bookkeeping into a structured, auditable system. For the distributor owner, demand-driven alerts, EOD digests, and date-range profit reports replace guesswork with data-backed purchasing.

## License

MIT - see LICENSE.
