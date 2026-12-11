Workflow: A B2B FMCG distributor's daily order desk, where sales ops manually read Hinglish texts, Marathi/Hindi voice notes, handwritten chit photos, and PDF purchase orders on WhatsApp and retype them into Tally/ERP after checking stock and credit by hand.
Input: Live WhatsApp messages (or simulator uploads) across 4 formats (text, `.ogg`/`.wav` voice note, handwritten chit `.jpg`/`.png`, and `.pdf` PO) in English, Hinglish, Hindi, and Marathi via an open-source NestJS Baileys gateway backed by PostgreSQL session storage.
Action: A Context Gatekeeper Agent (`gemini-decision-1` + `pgvector`) decides whether to inject open thread history or start a fresh order chat; SIE transcribes/extracts/embeds/reranks messy item names into typed order JSON, enforces stock and buyer credit-limit rules, holds money-committing orders for human approval, checks every outgoing reply with SIE Guard, and sends the approved confirmation back on WhatsApp in the buyer's language.
Proof: Live Next.js Command Center trace + automated 6-case evaluation (`scripts/run_demo_cases.py`) + `pytest` verifying 4 input formats, 4 languages, confidence-scored messy SKU matching, "ask instead of guessing" ambiguity handling, credit-limit rule holds, context gating, and SIE Guard enforcement.

Superlinked has permission to republish this project as an example.

# Kiro OrderDesk — Agentic B2B WhatsApp Distributor Copilot


Kiro OrderDesk turns unstructured B2B WhatsApp orders (Hinglish texts, Marathi/Hindi voice notes, handwritten kirana chit photos, and PDF purchase orders) into verified, SKU-matched, credit-checked transactions—with human-in-the-loop approval before any stock or ledger balance is committed.

---

## Live Screenshots

### Overview (`/`)
![Overview Landing Page](docs/screenshots/overview.png)

### Order Desk Command Center (`/desk`)
![Order Desk 3-Pane Workspace](docs/screenshots/desk.png)

### Daily Summary & EOD Operations (`/summary`)
![Daily Summary Dashboard](docs/screenshots/summary.png)

### Catalog, Credit & Purchase Bill Restock (`/ledger`)
![Catalog, Credit Ledger and Restock](docs/screenshots/ledger.png)

### WhatsApp Connect & Owner Alerts (`/settings`)
![WhatsApp Settings and Owner Alerts](docs/screenshots/settings.png)

---

## What Already Exists & What Kiro OrderDesk Handles Better

| Existing Product | What It Handles | What Kiro OrderDesk Solves That It Doesn't |
|---|---|---|
| **Zoho Inventory / TallyPrime** | Clean structured invoices, GST ledger, stock accounting | Expects manual data entry; cannot parse Hinglish texts, Marathi voice notes, or photos of scratched kirana chits |
| **Interakt / Wati / Bikayi** | Template WhatsApp broadcasts & rigid button-menu catalogues | Breaks on free-form mixed-language orders (`"Maggi 12 wala box"`), lacks confidence-gated SKU matching, credit-rule holds, and thread context gating |

---

## Key Features & Safeguards

- **Multimodal & Multilingual Ingestion (4 Formats · 4 Languages):**
  - Processes WhatsApp **Text**, **Voice Notes** (`.ogg` Opus / `.m4a` converted via GStreamer/`ffmpeg` to 16kHz mono WAV for SIE `openai/whisper-large-v3-turbo`), **Handwritten Chit Photos** (EXIF-normalized via Pillow + Gemini Flash/Pro vision), and **PDF Purchase Orders** (`pypdf`) across **English, Hinglish, Hindi, and Marathi**.
- **Context Gatekeeper Agent (`gemini-decision-1`):**
  - Evaluates each inbound message against open thread summaries and vector similarity to decide `CONTINUE_THREAD` (follow-up edits like `"Ok make it 2 boxes only"`) vs. `NEW_CHAT` (preventing stale order leakage).
- **108-SKU Catalog, SIE Reranking & No-Guessing Threshold:**
  - Seeds **108 priced Indian FMCG SKUs** aligned with `Qwen/Qwen3-Embedding-4B` document vectors, combined with fuzzy typo/pack recall (`"aanta"` → `"atta"`), `fastino/gliner2-large-v1`, and `Qwen/Qwen3-Reranker-0.6B`. Ambiguous requests (below `0.58` confidence or `0.06` margin) prompt clarification with candidate prices instead of guessing wrong SKUs.
- **Order Lifecycle (`Confirmed → Dispatched → Delivered`) & WhatsApp Auto-Reply:**
  - Supports toggling live WhatsApp auto-reply (`app_settings.auto_reply_whatsapp`) across incoming messages, simulations, and DB-backed demo cases, followed by one-click human approval (**Confirm Order**), dispatch updates with vehicle/ETA notes (**Confirm Dispatch**), and delivery receipts (**Mark Delivered**) pushed back to the buyer on WhatsApp.
- **SIE Guard & Customer Stockout Shield:**
  - Verifies every outgoing reply with `Qwen/Qwen3Guard-Gen-4B` plus policy rules that keep stockout/shortage alerts internal for the distributor owner and block false confirmations on credit-held or rejected orders.
- **Guest Demo + Multi-Tenant Distributor Accounts (WhatsApp OTP):**
  - Preserves the pre-seeded **Guest Demo** workspace untouched (`owner_user_id = NULL`), while `/login` lets new distributors register with their name, business name, and WhatsApp number, receive a 6-digit OTP from the connected WhatsApp gateway, link their own WhatsApp session in `/settings`, and manage their own catalog (`/ledger` — add products, edit sell prices, delete, or load a starter catalog).
- **Categorized WhatsApp Catalog Browser & Unlisted Item Guard:**
  - Buyers asking `"Share me catalog"` receive a category-grouped overview and can reply with any category (e.g., `Biscuits`, `Instant Noodles`) to browse items and prices; unlisted items (below `0.25` confidence) clearly report unavailability instead of guessing unrelated SKUs.
- **Date-Range Excel (`.xlsx`) Profit Reports & Owner WhatsApp Delivery:**
  - Export multi-sheet `.xlsx` workbooks (`Products Sold`, `Orders`, `Daily Summary`, `Weekly Summary`, `Monthly Summary`) filtered by `From` / `To` date range with cost price, net profit, and margin %, or send the `.xlsx` report directly to the owner on WhatsApp from `/summary`.
- **Installable PWA:**
  - Includes Web App Manifest (`manifest.webmanifest`), Service Worker (`sw.js`), app icons, and a visible **Install App** button across desktop and mobile.
- **Credit Holds & Buyer Payment Release:**
  - Enforces `credit_limit - outstanding_balance` rules (`held_credit` status with rupee math explanation). Recording a payment in `/ledger` (`POST /api/v1/customers/{id}/payment`) automatically reduces outstanding balance and unlocks eligible held orders.
- **Purchase Bill Analyzer & Margin Estimator:**
  - Upload supplier bills (PDF, photo, or pasted text) to auto-match SKUs, edit qty/unit cost inline, estimate gross margin, and increment catalog stock in one click.
- **Demand-Driven Owner Alerts & EOD Digest:**
  - Tracks 7-day buyer demand velocity alongside low-stock SKUs to suggest reorder quantities and estimated procurement costs, with one-click WhatsApp EOD digest and alert dispatch.
- **Tally / Excel-Ready CSV Exports:**
  - Export approved orders (`/api/v1/export/orders.csv`) and committed purchase bills (`/api/v1/export/purchase-bills.csv`).
- **7-Entry Pagination & Responsive Operator UI:**
  - Paginated (7 entries per page) across `/desk` buyer threads, `/summary` inbound feed & top SKUs, and `/ledger` SKU catalog.

---

## Architecture

1. **`whatsapp-gateway/` (NestJS + `@whiskeysockets/baileys` `^7.1.1`)**
   - Connects directly to WhatsApp Web via **QR Code** or **8-digit Pairing Code** (`Linked Devices`) with automatic `515` (`restartRequired`) reconnects and `@lid` / `remoteJidAlt` resolution.
   - Persists cryptographic WhatsApp session state (`creds` + Signal keys using `BufferJSON`) inside the backend database (`whatsapp_auth_sessions`), while redacting private keys in inspection previews.
   - Captures inbound text, voice notes, images, and PDFs and sends approved/dispatched multilingual replies back to WhatsApp (protected by `WHATSAPP_ALLOWED_JIDS` safe-mode allowlist).

2. **`backend/` (Python FastAPI + SIE + Gemini)**
   - **SIE (`sie-sdk` / `api.superlinked.com`):** Audio transcription (`openai/whisper-large-v3-turbo`), embeddings (`Qwen/Qwen3-Embedding-4B`), cross-encoder reranking (`Qwen/Qwen3-Reranker-0.6B`), entity extraction (`fastino/gliner2-large-v1`), and safety guardrails (`Qwen/Qwen3Guard-Gen-4B`).
   - **Context Gatekeeper & Multimodal Vision:** `gemini-decision-1` (with `gemini-3.5-flash-lite` fallback) for thread routing, and `gemini-3.5-flash` / `gemini-2.5-pro` + Pillow EXIF normalization for chit/bill vision.
   - **Dual Storage:** Runs on **PostgreSQL + `pgvector`** via Docker Compose or **zero-config SQLite + local cosine vectors** out of the box (`DEMO_FALLBACK_MODE=true` supported when API keys are unset; `AUTO_SEED_DEMO_DATA=false` keeps live WhatsApp workspaces clean while still seeding the 108-SKU catalog).

3. **`frontend/` (Next.js App Router + Tailwind CSS)**
   - **`/` (Overview):** Full-bleed Vanta.js Waves hero with live telemetry, System Flow diagram, interactive WhatsApp-to-Order preview workbench, 6-case evaluation matrix, auto-advancing 5-stage runtime pipeline, and operational safeguards.
   - **`/desk` (Order Desk):** 3-pane Command Center with paginated buyer threads (7 per page), compact Demo Scenarios runner, Context Gatekeeper & collapsible trace bar, `Order Review | Raw JSON` tabs, fulfillment confirmation/dispatch/delivery dock, and floating toast notifications.
   - **`/summary` (Daily Summary):** Asymmetric operations cockpit with Owner WhatsApp EOD Digest, revenue & order-mix KPIs, proportional format/language telemetry bars, paginated inbound feed, top requested SKUs, tabbed/paginated Pending Actions & Holds, demand-driven stock & credit alerts, and Orders CSV export.
   - **`/ledger` (Catalog, Credit & Restock):** Asymmetric 7/5 workspace with **Upload Purchase Bill & Estimate Cost**, paginated searchable 108-SKU catalog (7 per page), buyer credit ledger with **Record Payment** settlement, and internal **Stock & Demand Alerts**.
   - **`/settings` (WhatsApp Connect & Owner Alerts):** QR Code / 8-digit Pairing Code WhatsApp linking, redacted DB Session Vault inspection, Auto-Reply toggle, Safe Mode allowlist, and Owner WhatsApp Alerts configuration.

4. **`video/` (Remotion + Playwright + Edge-TTS Demo Video Pipeline)**
   - End-to-end automated video workflow: [`scenes.json`](video/scenes.json) narration script → [`generate_voice.mjs`](video/generate_voice.mjs) (`audio/*.mp3` + `subtitles.srt` + `timeline.json`) → [`record_ui.mjs`](video/record_ui.mjs) live browser captures across all 5 routes → Remotion render ([`video/kiro-orderdesk-demo.mp4`](video/kiro-orderdesk-demo.mp4), `1920×1080` @ 30fps).

---

## Automated 6-Case Verification Suite

Both `pytest` and `scripts/run_demo_cases.py` verify these 6 end-to-end scenarios:

1. `case1_hinglish_text` — Messy Hinglish WhatsApp text → SKU match (`MAG-70G-12`, `TATA-SALT-1KG`) → `pending_approval`
2. `case2_marathi_voice` — Marathi `.wav` voice note → Whisper transcription → Marathi reply + `SIE Guard PASS`
3. `case3_chit_photo` — Handwritten kirana chit `.png` → Gemini Vision extraction → multi-SKU line totals
4. `case4_unclear_ask` — Ambiguous request (`"Naya order: 20 atta aur 5 cold drink bhej do"`) → confidence `< 0.58` → asks clarification with SKU options & prices instead of guessing
5. `case5_pdf_credit_hold` — B2B `.pdf` PO exceeding available credit → `held_credit` with rupee math explanation
6. `case6_context_followup` — Follow-up edit vs. fresh order → Context Gatekeeper `CONTINUE_THREAD` vs. `NEW_CHAT`

---

## Quickstart

### 1. Environment & Optional PostgreSQL + `pgvector`
```bash
cp .env.example .env
# Fill in SIE_API_KEY and GEMINI_API_KEY in .env
# Optional: DEMO_FALLBACK_MODE=true runs deterministic offline fallback when keys are unset
docker compose up -d postgres
```
*(Skip `docker compose` to use the zero-config SQLite + local vector default in `.env.example`.)*

### 2. Start Python FastAPI Backend (`http://localhost:8000`)
```bash
cd backend
uv sync
uv run python -m app.db.seed
uv run uvicorn app.main:app --reload --port 8000
```

### 3. Start NestJS WhatsApp Gateway (`http://localhost:3001`)
```bash
cd whatsapp-gateway
npm install
npm run start:dev
```

### 4. Start Next.js Frontend (`http://localhost:3000`)
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` (or your configured frontend port) for Overview, `/desk` for the Order Desk Command Center, `/summary` for Daily Summary, `/ledger` for Catalog, Credit & Purchase Bill Restock, and `/settings` to connect WhatsApp and configure Owner Alerts.

### 5. Run Automated Tests & Demo Suite
```bash
cd backend
DATABASE_URL="sqlite+aiosqlite:///./test_verify.db" uv run pytest tests/ -v
uv run python scripts/run_demo_cases.py
```

### 6. Start All Services Together
```bash
./start-dev.sh
```

---

## License

MIT — see [LICENSE](LICENSE).
