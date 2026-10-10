#!/usr/bin/env bash
# Detiene la pila local creada por levantar.sh / ejecutar.sh. Uso: bash supabase/e2e/detener.sh <carpeta TMP_E2E>
TMP="${1:?Indica la carpeta temporal de la pila}"
if [ -f "$TMP/pids" ]; then
  while read -r pid; do kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true; done < "$TMP/pids"
fi
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
if [ -d "$TMP/pg" ]; then
  if [ "$(id -u)" = "0" ]; then runuser -u postgres -- "$PGBIN/pg_ctl" -D "$TMP/pg" stop -m fast >/dev/null 2>&1 || true
  else "$PGBIN/pg_ctl" -D "$TMP/pg" stop -m fast >/dev/null 2>&1 || true; fi
fi
rm -rf "$TMP"
