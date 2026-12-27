#!/bin/bash
# Levanta PostgreSQL de prueba + OpenAI simulado + backend Go + frontend compilado.  MODE=open (por defecto) | login
ROOT=$(cd "$(dirname "$0")/.." && pwd); MODE=${MODE:-open}
pkill -f fake_openai.py; pkill -f dictamia-bin; pkill -f "vite preview"; sleep 0.5
bash "$ROOT/e2e/pg.sh" >/dev/null 2>&1
su postgres -c "psql -qc 'DROP DATABASE IF EXISTS dictamia_e2e' -c 'CREATE DATABASE dictamia_e2e OWNER dictamia'"
(python3 "$ROOT/e2e/fake_openai.py" > /tmp/fake.log 2>&1 &)
cd "$ROOT/backend" && go build -o /tmp/dictamia-bin . || exit 1
COMMON="OPENAI_BASE_URL=http://127.0.0.1:8098 OPENAI_API_KEY=sk-test PORT=8099 RATE_LIMIT_PER_MIN=600 ALLOWED_ORIGINS=http://localhost:4173 DATABASE_URL=postgres://dictamia:dictamia@localhost:5432/dictamia_e2e?sslmode=disable"
if [ "$MODE" = "open" ]; then
  (env $COMMON OPEN_ACCESS=true /tmp/dictamia-bin > /tmp/api.log 2>&1 &)
else
  HASH=$(printf 'clave-de-prueba-1\n' | go run ./cmd/hashpw 2>/dev/null)
  (env $COMMON COOKIE_SECURE=false SESSION_SECRET=$(printf 'x%.0s' {1..40}) AUTH_USERS="ana@x.pe:$HASH" /tmp/dictamia-bin > /tmp/api.log 2>&1 &)
fi
cd "$ROOT/frontend" && VITE_API_URL=http://localhost:8099 npm run build >/dev/null 2>&1 && (npx vite preview --port 4173 --strictPort > /tmp/web.log 2>&1 &)
sleep 3; curl -s -o /dev/null -w "web %{http_code} " localhost:4173; curl -s localhost:8099/healthz; echo
