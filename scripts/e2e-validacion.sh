#!/usr/bin/env bash
# E2E de validación: arranca el servidor, comprueba health/login/datos y lo detiene.
set -u
cd "$(dirname "$0")/.."

# Credenciales desde .env vía dotenv (tolera CRLF y valores con espacios).
EMAIL=$(node -e "require('dotenv').config({quiet:true});process.stdout.write((process.env.ADMIN_SEED_EMAIL||'').trim())")
PASS=$(node -e "require('dotenv').config({quiet:true});process.stdout.write((process.env.ADMIN_SEED_PASSWORD||'').trim())")
if [ -z "$EMAIL" ] || [ -z "$PASS" ]; then
  echo '[E2E] Defina ADMIN_SEED_EMAIL y ADMIN_SEED_PASSWORD en .env para probar el login.' >&2
  exit 1
fi

LOG_DIR="${TMPDIR:-/tmp}/sysjuridico-e2e"
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/servidor.log"
OUT="$LOG_DIR/resultado.txt"
HEALTH="$LOG_DIR/health.json"
PORT="${E2E_PORT:-4070}"

pkill -f 'node server/server.js' >/dev/null 2>&1
rm -f "$LOG" "$OUT"

PORT=$PORT node server/server.js > "$LOG" 2>&1 &
SRV_PID=$!

for _ in $(seq 1 25); do
  if curl -s -m 3 "http://127.0.0.1:$PORT/api/health" > "$HEALTH" 2>/dev/null \
     && [ -s "$HEALTH" ]; then
    break
  fi
  sleep 2
done

{
  echo '=== LOG DE ARRANQUE (DB) ==='
  grep -E '^\[DB\]|^\[SEED\]|^\[SERVER\]' "$LOG"
  echo
  echo '=== /api/health ==='
  cat "$HEALTH"; echo
} >> "$OUT"

TOKEN=$(curl -s -m 20 -X POST "http://127.0.0.1:$PORT/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}" \
  | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.parse(s).token||'')}catch(e){console.log('')}})")

{
  echo
  echo "=== login: token de ${#TOKEN} caracteres ==="
  if [ -z "$TOKEN" ]; then
    echo '[E2E] ERROR: el login falló. Revise ADMIN_SEED_EMAIL/ADMIN_SEED_PASSWORD en .env.'
  fi
  for EP in expedientes clientes agenda creditos requisitos; do
    printf '%s -> ' "$EP"
    curl -s -m 25 "http://127.0.0.1:$PORT/api/$EP" -H "Authorization: Bearer $TOKEN" \
      | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const j=JSON.parse(s);const a=j.data||j.datos||j;console.log(Array.isArray(a)?a.length+' registro(s)':JSON.stringify(a).slice(0,140))}catch(e){console.log('no-json: '+s.slice(0,80))}})"
  done
  printf 'dashboard -> '
  curl -s -m 25 "http://127.0.0.1:$PORT/api/dashboard" -H "Authorization: Bearer $TOKEN" \
    | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const j=JSON.parse(s);console.log(JSON.stringify(j.data||j).slice(0,300))}catch(e){console.log('no-json')}})"
} >> "$OUT" 2>&1

kill "$SRV_PID" >/dev/null 2>&1
sleep 1
pkill -f 'node server/server.js' >/dev/null 2>&1
echo '=== FIN ===' >> "$OUT"
cat "$OUT"

# Código de salida: 0 solo si hubo login válido.
[ -n "$TOKEN" ] || exit 2
