#!/bin/bash
# Levanta PostgreSQL de prueba y ejecuta las pruebas del backend. Uso: bash e2e/test-backend.sh [args de go test]
ROOT=$(cd "$(dirname "$0")/.." && pwd)
bash "$ROOT/e2e/pg.sh" >/dev/null 2>&1
export TEST_DATABASE_URL='postgres://dictamia:dictamia@localhost:5432/dictamia_test?sslmode=disable'
cd "$ROOT/backend" && go vet ./... && go test -count=1 "${@:-./...}" 2>&1 | grep -v "^20"
