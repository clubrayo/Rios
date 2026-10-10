#!/usr/bin/env bash
# Levanta una pila Supabase local (Postgres + Supabase Auth + PostgREST + pasarela)
# para probar la aplicación de punta a punta. Requiere Linux, PostgreSQL 15+ y los
# binarios oficiales de PostgREST y Supabase Auth en $BIN (ver supabase/e2e/README.md).
set -euo pipefail
cd "$(dirname "$0")/../.."
BIN="${BIN:?Indica en BIN la carpeta con los binarios postgrest y auth}"
TMP="${TMP_E2E:-$(mktemp -d)}"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
export PATH="$PGBIN:$PATH"
PGPORT=54330
SECRETO="secreto-local-de-pruebas-de-al-menos-32-caracteres"
RUN_AS=""
if [ "$(id -u)" = "0" ]; then RUN_AS="runuser -u postgres --"; chown postgres "$TMP"; fi

$RUN_AS initdb -D "$TMP/pg" -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
$RUN_AS pg_ctl -D "$TMP/pg" -o "-p $PGPORT -k /tmp -c listen_addresses=127.0.0.1" -l "$TMP/pg.log" start >/dev/null 2>&1 </dev/null
PSQL="psql -h 127.0.0.1 -p $PGPORT -U postgres -v ON_ERROR_STOP=1 -q"
$PSQL -c "create database rios" >/dev/null
$PSQL -d rios -f supabase/e2e/roles.sql >/dev/null

# 1) Supabase Auth crea su esquema `auth` con sus propias migraciones
# Cada proceso corre en su propio grupo (setsid) y su PID queda en $TMP/pids para detenerlo con detener.sh.
(cd "$BIN" && exec setsid env GOTRUE_DB_DRIVER=postgres \
  DATABASE_URL="postgres://supabase_auth_admin:local@127.0.0.1:$PGPORT/rios?search_path=auth&sslmode=disable" \
  GOTRUE_DB_MIGRATIONS_PATH="$BIN/migrations" API_EXTERNAL_URL=http://127.0.0.1:54321/auth/v1 GOTRUE_SITE_URL=http://localhost:3000 \
  GOTRUE_URI_ALLOW_LIST="http://localhost:3000/**" GOTRUE_JWT_SECRET="$SECRETO" GOTRUE_JWT_EXP=3600 GOTRUE_JWT_AUD=authenticated \
  GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated GOTRUE_JWT_ADMIN_ROLES=service_role GOTRUE_EXTERNAL_EMAIL_ENABLED=true \
  GOTRUE_MAILER_AUTOCONFIRM=true GOTRUE_DISABLE_SIGNUP=false PORT=9999 GOTRUE_API_HOST=127.0.0.1 GOTRUE_LOG_LEVEL=warn \
  ./auth) > "$TMP/auth.log" 2>&1 </dev/null &
echo $! >> "$TMP/pids"
for i in $(seq 1 60); do curl -sf http://127.0.0.1:9999/health >/dev/null && break; sleep 1; done
curl -sf http://127.0.0.1:9999/health >/dev/null || { echo "Supabase Auth no arrancó"; cat "$TMP/auth.log"; exit 1; }

# 2) Migraciones y semilla del proyecto (igual que en Supabase)
for f in supabase/migrations/*.sql; do $PSQL -d rios -f "$f" >/dev/null; done
$PSQL -d rios -f supabase/seed.sql >/dev/null

# 3) PostgREST y pasarela
cat > "$TMP/postgrest.conf" <<CONF
db-uri = "postgres://authenticator:local@127.0.0.1:$PGPORT/rios"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SECRETO"
server-host = "127.0.0.1"
server-port = 54331
CONF
setsid "$BIN/postgrest" "$TMP/postgrest.conf" > "$TMP/postgrest.log" 2>&1 </dev/null &
echo $! >> "$TMP/pids"
setsid node supabase/e2e/pasarela.mjs > "$TMP/pasarela.log" 2>&1 </dev/null &
echo $! >> "$TMP/pids"
for i in $(seq 1 30); do curl -sf http://127.0.0.1:54331/ >/dev/null && break; sleep 1; done

ANON=$(node supabase/e2e/jwt.mjs "$SECRETO" anon)
SERVICE=$(node supabase/e2e/jwt.mjs "$SECRETO" service_role)
cat > "$TMP/entorno" <<ENV
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON
E2E_SERVICE_KEY=$SERVICE
E2E_PSQL_PORT=$PGPORT
E2E_TMP=$TMP
ENV
echo "Pila lista. Variables en $TMP/entorno"
