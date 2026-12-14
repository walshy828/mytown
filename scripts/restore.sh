#!/usr/bin/env bash
# Restore a backup made by scripts/backup.sh into this checkout's database and data/ folder.
# New site: git clone, copy and edit .env, `docker compose up -d db`, then run this.
#
#   scripts/restore.sh /path/to/backup               # database + files, replaces what is here (asks first)
#   scripts/restore.sh /path/to/backup --yes         # no question
#   scripts/restore.sh /path/to/backup --db-only     # or --data-only
#   scripts/restore.sh /path/to/backup --into-db scratch   # database only, into a NEW database "scratch" (a trial run)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
SRC="${1:-}"; [ -n "$SRC" ] && shift || { sed -n '2,8p' "$0"; exit 2; }
DO_DB=1; DO_DATA=1; YES=0; INTO=""
while [ $# -gt 0 ]; do
  case "$1" in
    --yes) YES=1; shift;;
    --db-only) DO_DATA=0; shift;;
    --data-only) DO_DB=0; shift;;
    --into-db) INTO="$2"; DO_DATA=0; shift 2;;
    *) echo "unknown option: $1" >&2; exit 2;;
  esac
done

DUMP="$SRC/db-latest.dump"
[ "$DO_DB" = 0 ] || [ -f "$DUMP" ] || { echo "no $DUMP" >&2; exit 1; }
[ "$DO_DATA" = 0 ] || [ -d "$SRC/data" ] || { echo "no $SRC/data (use --db-only)" >&2; exit 1; }
[ -f .env ] || { echo "no .env here: copy .env.example to .env and fill it in first" >&2; exit 1; }
set -a; . ./.env; set +a
PGU="${POSTGRES_USER:-towndigest}"; PGD="${POSTGRES_DB:-towndigest}"
DATA_DST="${HOST_DATA_DIR:-$ROOT/data}"
docker compose exec -T db pg_isready -U "$PGU" -q || { echo "database container is not running (docker compose up -d db)" >&2; exit 1; }

[ -f "$SRC/MANIFEST.txt" ] && { echo "--- backup:"; cat "$SRC/MANIFEST.txt"; echo "---"; }

if [ -n "$INTO" ]; then
  echo "==> trial restore into new database '$INTO' (the live '$PGD' is not touched)"
  docker compose exec -T db psql -U "$PGU" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$INTO\"" -c "CREATE DATABASE \"$INTO\""
  docker compose exec -T db pg_restore -U "$PGU" -d "$INTO" --no-owner --exit-on-error < "$DUMP"
  echo "done. Look around with: docker compose exec db psql -U $PGU -d $INTO ; drop it with: docker compose exec db dropdb -U $PGU $INTO"
  exit 0
fi

if [ "$YES" = 0 ]; then
  WHAT=""; [ "$DO_DB" = 1 ] && WHAT="database '$PGD'"; [ "$DO_DATA" = 1 ] && WHAT="${WHAT:+$WHAT and }the files in $DATA_DST"
  echo "This REPLACES $WHAT with the backup."
  read -r -p "Type 'restore' to go on: " ans; [ "$ans" = restore ] || { echo "cancelled"; exit 1; }
fi

echo "==> stopping worker, ocr, mcp, web"
docker compose stop worker ocr mcp web >/dev/null 2>&1 || true

if [ "$DO_DB" = 1 ]; then
  echo "==> database"
  docker compose exec -T db psql -U "$PGU" -d postgres -v ON_ERROR_STOP=1 \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$PGD' AND pid <> pg_backend_pid()" >/dev/null
  docker compose exec -T db psql -U "$PGU" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$PGD\"" -c "CREATE DATABASE \"$PGD\""
  docker compose exec -T db pg_restore -U "$PGU" -d "$PGD" --no-owner --exit-on-error < "$DUMP"
fi

if [ "$DO_DATA" = 1 ]; then
  echo "==> files -> $DATA_DST"
  mkdir -p "$DATA_DST"
  rsync -a "$SRC/data/" "$DATA_DST/"
fi

if [ "$DO_DB" = 1 ]; then
  echo "==> migrations (brings an older dump up to this code's schema)"
  docker compose run --rm --no-deps worker towndigest migrate
fi

echo "==> starting"
docker compose up -d
echo "done. Check /admin (sign in with an editor from the old site) and the Overview tab."
