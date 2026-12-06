#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Starting Kiro OrderDesk services..."

(cd "$ROOT_DIR/backend" && uv run python -m app.db.seed && uv run uvicorn app.main:app --host 0.0.0.0 --port 8000) &
PID_BACKEND=$!

(cd "$ROOT_DIR/whatsapp-gateway" && npm run start:dev) &
PID_WA=$!

(cd "$ROOT_DIR/frontend" && npm run dev) &
PID_FE=$!

trap "kill $PID_BACKEND $PID_WA $PID_FE 2>/dev/null || true" EXIT

echo ""
echo "  OrderDesk UI:       http://localhost:3000"
echo "  WhatsApp Connect:   http://localhost:3000/settings"
echo "  Python FastAPI API: http://localhost:8000/docs"
echo "  NestJS WA Gateway:  http://localhost:3001/wa/status"
echo ""
wait
