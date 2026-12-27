#!/bin/bash
# Levanta OpenAI simulado + backend Go + frontend compilado para las pruebas en navegador real.
ROOT=$(cd "$(dirname "$0")/.." && pwd)
pkill -f fake_openai.py; pkill -f dictamia-bin; pkill -f "vite preview"; sleep 0.5
(python3 "$ROOT/e2e/fake_openai.py" > /tmp/fake.log 2>&1 &)
cd "$ROOT/backend" && go build -o /tmp/dictamia-bin . || exit 1
HASH=$(printf 'clave-de-prueba-1\n' | go run ./cmd/hashpw 2>/dev/null)
(OPENAI_BASE_URL=http://127.0.0.1:8098 OPENAI_API_KEY=sk-test PORT=8099 COOKIE_SECURE=false RATE_LIMIT_PER_MIN=300 SESSION_SECRET=$(printf 'x%.0s' {1..40}) AUTH_USERS="ana@x.pe:$HASH" ALLOWED_ORIGINS=http://localhost:4173 /tmp/dictamia-bin > /tmp/api.log 2>&1 &)
cd "$ROOT/frontend" && VITE_API_URL=http://localhost:8099 npm run build >/dev/null 2>&1 && (npx vite preview --port 4173 --strictPort > /tmp/web.log 2>&1 &)
sleep 3; curl -s -o /dev/null -w "web %{http_code}\n" localhost:4173; curl -s localhost:8099/healthz; echo
