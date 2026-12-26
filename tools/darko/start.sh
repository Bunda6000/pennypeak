#!/usr/bin/env bash
# Runs the whole app on this machine with its own empty database, for manual testing as Darko.
# Nothing here touches the live app or its data. Run it from the repo root after `pnpm install`.
set -euo pipefail
cd "$(dirname "$0")/../.."
PG=${PG_BIN:-/usr/lib/postgresql/16/bin}
DATA=${DARKO_DATA:-/tmp/darko-db}
AS=()
# PostgreSQL refuses to run as root.
[ "$(id -u)" = 0 ] && AS=(su postgres -s /bin/bash -c)
run() { if [ ${#AS[@]} -gt 0 ]; then "${AS[@]}" "$1"; else bash -c "$1"; fi; }

if [ ! -d "$DATA/d" ]; then
  mkdir -p "$DATA"
  [ "$(id -u)" = 0 ] && chown postgres "$DATA"
  run "$PG/initdb -D $DATA/d -A trust -U postgres >/dev/null"
fi
run "$PG/pg_ctl -D $DATA/d status >/dev/null || $PG/pg_ctl -D $DATA/d -w -o '-p 5479 -k /tmp' -l $DATA/log start >/dev/null"
run "$PG/createdb -h localhost -p 5479 -U postgres darko 2>/dev/null || true"

# Made-up values for this machine only.
export DATABASE_URL=postgresql://postgres@localhost:5479/darko DIRECT_URL=postgresql://postgres@localhost:5479/darko
export JWT_SECRET=darko-local-only-darko-local-only-1234 INBOUND_EMAIL_SECRET=darko-local-secret-1234
export INBOX_EMAIL_DOMAIN=bills.local.test PORT=3000 NODE_ENV=development
(cd packages/shared && npm run build >/dev/null)
(cd packages/finance-engine && npm run build >/dev/null)
(cd apps/api && npx prisma generate >/dev/null && npx prisma migrate deploy | tail -1 && npm run build >/dev/null)
(cd apps/api && exec nohup node dist/main.js) >"$DATA/api.log" 2>&1 </dev/null &
# The API accepts sign-ins only from this port.
(cd apps/web && exec nohup npx vite --port 5173 --strictPort) >"$DATA/web.log" 2>&1 </dev/null &
for _ in $(seq 30); do curl -sf localhost:5173/api/v1/health >/dev/null && echo "Ready: http://localhost:5173" && exit 0; sleep 1; done
echo "Did not start; see $DATA/api.log and $DATA/web.log" >&2
exit 1
