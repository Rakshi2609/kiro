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
     - Outgoing reply safety verification (`guard` / Qwen3Guard)
   - **Context Gatekeeper Agent (`gemini-decision-1` with `gemini-2.5-flash-lite` fallback)**:
     - Evaluates each inbound message against open thread summaries + `pgvector` similarity to decide `CONTINUE_THREAD` vs `NEW_CHAT` before injecting history.
   - **Gemini Multimodal & Multilingual Fallback (`gemini-2.5-flash`)**:
     - Handwritten chit OCR, complex PDF PO parsing, and natural replies in English, Hinglish, Hindi, and Marathi.
   - **Rule & Credit Engine**:
     - Stock availability checks (full fill / partial fill / backorder) and buyer credit-limit checks (`credit_limit - outstanding_balance`).
     - Human-in-the-loop approval gate before committing money or sending confirmations.

3. **`frontend/` (Next.js App Router + Tailwind CSS)**
   - 3-pane Distributor Command Center: Live WhatsApp threads, Context Gatekeeper badges, SKU confidence bars, structured JSON payload, SIE Guard badge, Human Approval button, 5-Case Demo Launcher, and `/settings` for QR/Pairing Code WhatsApp linking.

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

Open `http://localhost:3000` for the OrderDesk Command Center and `http://localhost:3000/settings` to connect WhatsApp via QR code or 8-digit pairing code.

### 5. Run Automated Verification & 5-Case Demo Suite
```bash
cd backend
uv run pytest tests/
uv run python scripts/run_demo_cases.py
```
