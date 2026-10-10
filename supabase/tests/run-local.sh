#!/usr/bin/env bash
# Levanta un Postgres temporal, aplica migraciones + semilla y ejecuta la verificación.
# Uso: npm run db:test   (requiere binarios de PostgreSQL 15+ en el PATH o en /usr/lib/postgresql)
set -euo pipefail
cd "$(dirname "$0")/../.."

PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
export PATH="$PGBIN:$PATH"
DATA="$(mktemp -d)"
PORT="${PORT:-54329}"
RUN_AS=""
if [ "$(id -u)" = "0" ]; then RUN_AS="runuser -u postgres --"; chown postgres "$DATA"; fi

# UTF-8 como Supabase (necesario para tildes y ñ en la búsqueda)
$RUN_AS initdb -D "$DATA" -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
$RUN_AS pg_ctl -D "$DATA" -o "-p $PORT -k /tmp" -l "$DATA/log" start >/dev/null
trap '$RUN_AS pg_ctl -D "$DATA" stop -m fast >/dev/null; rm -rf "$DATA"' EXIT

PSQL="psql -h /tmp -p $PORT -U postgres -v ON_ERROR_STOP=1 -q"
$PSQL -c "create database rios" >/dev/null
$PSQL -d rios -f supabase/tests/stub_supabase.sql
for f in supabase/migrations/*.sql; do echo "Aplicando $f"; $PSQL -d rios -f "$f"; done
echo "Aplicando semilla"; $PSQL -d rios -f supabase/seed.sql
echo "Verificando…"; $PSQL -d rios -f supabase/tests/verificacion.sql
