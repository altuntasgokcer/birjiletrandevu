#!/bin/zsh
set -euo pipefail

ROOT="/Users/altuntasgokcer/Documents/New project"
BACKEND_DIR="$ROOT/backend-v2"
FRONTEND_DIR="$ROOT/frontend-react"
LOG_DIR="$ROOT/.codex/local-logs"
BACKEND_LOG="$LOG_DIR/backend-v2.log"
FRONTEND_LOG="$LOG_DIR/frontend-react.log"

mkdir -p "$LOG_DIR"

echo "Ports temizleniyor (4001, 5174)..."
lsof -ti:4001 2>/dev/null | xargs kill -9 2>/dev/null || true
lsof -ti:5174 2>/dev/null | xargs kill -9 2>/dev/null || true

if [[ ! -d "$BACKEND_DIR/node_modules" ]]; then
  echo "Eksik: $BACKEND_DIR/node_modules"
  echo "Önce backend bağımlılıklarını kur:"
  echo "npm --prefix \"$BACKEND_DIR\" install"
  exit 1
fi

if [[ ! -d "$FRONTEND_DIR/node_modules" ]]; then
  echo "Eksik: $FRONTEND_DIR/node_modules"
  echo "Önce frontend bağımlılıklarını kur:"
  echo "npm --prefix \"$FRONTEND_DIR\" install"
  exit 1
fi

echo "Backend v2 başlatılıyor..."
npm --prefix "$BACKEND_DIR" start >"$BACKEND_LOG" 2>&1 &
BACK_PID=$!

cleanup() {
  if kill -0 "$BACK_PID" >/dev/null 2>&1; then
    kill "$BACK_PID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT INT TERM

echo "Backend health bekleniyor..."
for _ in {1..30}; do
  if curl -s http://127.0.0.1:4001/api/health >/dev/null 2>&1; then
    echo "Backend hazır: http://127.0.0.1:4001/api/health"
    break
  fi
  sleep 1
done

if ! curl -s http://127.0.0.1:4001/api/health >/dev/null 2>&1; then
  echo "Backend açılamadı. Son loglar:"
  tail -n 50 "$BACKEND_LOG" || true
  exit 1
fi

echo ""
echo "Lokal ortam hazır."
echo "Frontend URL: http://127.0.0.1:5174"
echo "Backend URL : http://127.0.0.1:4001/api/health"
echo "Admin       : 05000000000 / admin123"
echo ""
echo "Kapatmak için bu terminalde Ctrl+C."
echo "Backend log : $BACKEND_LOG"
echo "Frontend log: $FRONTEND_LOG"
echo ""

npm --prefix "$FRONTEND_DIR" run dev -- --host 127.0.0.1 --port 5174 2>&1 | tee "$FRONTEND_LOG"

