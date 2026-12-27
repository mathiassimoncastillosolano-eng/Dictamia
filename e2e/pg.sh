#!/bin/bash
# Levanta un PostgreSQL local de PRUEBA (Ubuntu) y deja la base dictamia_test lista. Solo para desarrollo.
pg_ctlcluster 16 main start 2>/dev/null
for i in $(seq 1 30); do su postgres -c "pg_isready -q" && break; sleep 0.5; done
su postgres -c "psql -tc \"SELECT 1 FROM pg_roles WHERE rolname='dictamia'\" | grep -q 1 || psql -qc \"CREATE ROLE dictamia LOGIN SUPERUSER PASSWORD 'dictamia'\""
su postgres -c "psql -tc \"SELECT 1 FROM pg_database WHERE datname='dictamia_test'\" | grep -q 1 || createdb -O dictamia dictamia_test"
