#!/usr/bin/env bash
# Prueba de punta a punta completa: pila Supabase local + app compilada + permisos.mjs.
# Uso: npm run build && BIN=/ruta/binarios bash supabase/e2e/ejecutar.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
export TMP_E2E="$(mktemp -d)"
chmod 755 "$TMP_E2E"
trap 'bash supabase/e2e/detener.sh "$TMP_E2E"' EXIT
bash supabase/e2e/levantar.sh > "$TMP_E2E/levantar.log" 2>&1 </dev/null || { cat "$TMP_E2E/levantar.log"; exit 1; }
set -a; source "$TMP_E2E/entorno"; set +a
# Proveedor de correo con clave inválida: el envío debe fallar sin marcar la cotización como enviada.
CORREO_PROVEEDOR=resend RESEND_API_KEY=clave-invalida CORREO_REMITENTE="Pruebas <pruebas@example.com>" NEXT_TELEMETRY_DISABLED=1 \
  setsid npm start > "$TMP_E2E/app.log" 2>&1 </dev/null &
echo $! >> "$TMP_E2E/pids"
for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:3000/ && break; sleep 1; done
node supabase/e2e/permisos.mjs
