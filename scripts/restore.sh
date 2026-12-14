#!/usr/bin/env bash
# Restore a backup made by scripts/backup.sh into a stack that is already deployed (docker compose, Dockhand, ...).
# New site: deploy the stack first (so the containers and an empty database exist), make sure the data share is mounted
# and has its marker (touch <data folder>/.mounted), then run this.
#
#   scripts/restore.sh /path/to/backup                  # database + files, replaces what is there (asks first)
#   scripts/restore.sh /path/to/backup --db-only        # (or --data-only); use --db-only when the files are already on the share
#   scripts/restore.sh /path/to/backup --yes            # no question
#   scripts/restore.sh /path/to/backup --into-db scratch    # database only, into a NEW database "scratch" (a trial run)
#   scripts/restore.sh /path/to/backup --project mytown     # which stack, if more than one
#   scripts/restore.sh /path/to/backup --no-guard           # skip the .mounted marker check
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; . "$HERE/lib.sh"

SRC="${1:-}"; if [ -z "$SRC" ] || [ "${SRC#-}" != "$SRC" ]; then sed -n '2,11p' "$0"; exit 2; fi; shift
DO_DB=1; DO_DATA=1; YES=0; INTO=""; PROJECT=""; NO_GUARD=0
while [ $# -gt 0 ]; do
  case "$1" in
    --yes) YES=1; shift;;
    --db-only) DO_DATA=0; shift;;
    --data-only) DO_DB=0; shift;;
    --into-db) INTO="$2"; DO_DATA=0; shift 2;;
    --project) PROJECT="$2"; shift 2;;
    --no-guard) NO_GUARD=1; shift;;
    *) die "unknown option: $1";;
  esac
done

DUMP="$SRC/db-latest.dump"
[ "$DO_DB" = 0 ] || [ -f "$DUMP" ] || die "no $DUMP"
[ "$DO_DATA" = 0 ] || [ -d "$SRC/data" ] || die "no $SRC/data (use --db-only)"
resolve_stack
[ -f "$SRC/MANIFEST.txt" ] && { echo "--- backup:"; cat "$SRC/MANIFEST.txt"; echo "---"; }

if [ -n "$INTO" ]; then
  echo "==> trial restore into new database '$INTO' (the live '$PGD' is not touched)"
  docker exec "$DB" psql -U "$PGU" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$INTO\"" -c "CREATE DATABASE \"$INTO\""
  docker exec -i "$DB" pg_restore -U "$PGU" -d "$INTO" --no-owner --exit-on-error < "$DUMP"
  echo "done. Look around: docker exec -it $DB psql -U $PGU -d $INTO ; drop it: docker exec $DB dropdb -U $PGU $INTO"
  exit 0
fi

[ "$DO_DATA" = 1 ] && guard_data strict

if [ "$YES" = 0 ]; then
  WHAT=""; [ "$DO_DB" = 1 ] && WHAT="database '$PGD'"
  [ "$DO_DATA" = 1 ] && WHAT="${WHAT:+$WHAT and }the files in $DATA_SRC"
  echo "This REPLACES $WHAT in stack '$PROJECT' with the backup."
  read -r -p "Type 'restore' to go on: " ans; [ "$ans" = restore ] || die "cancelled"
fi

# Remember what was there, stop everything except the database.
ALL="$(stack_ids)"; WAS_RUNNING=""
for c in $ALL; do
  [ "$c" = "$DB" ] && continue
  [ "$(docker inspect -f '{{.State.Running}}' "$c")" = true ] && WAS_RUNNING="$WAS_RUNNING $c"
  docker stop "$c" >/dev/null 2>&1 || true
done

if [ "$DO_DB" = 1 ]; then
  echo "==> database"
  docker exec "$DB" psql -U "$PGU" -d postgres -v ON_ERROR_STOP=1 \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$PGD' AND pid <> pg_backend_pid()" >/dev/null
  docker exec "$DB" psql -U "$PGU" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$PGD\"" -c "CREATE DATABASE \"$PGD\""
  docker exec -i "$DB" pg_restore -U "$PGU" -d "$PGD" --no-owner --exit-on-error < "$DUMP"
fi

if [ "$DO_DATA" = 1 ]; then
  echo "==> files -> $DATA_SRC"
  rsync -a "$SRC/data/" "$DATA_SRC/"
fi

if [ "$DO_DB" = 1 ] && [ -n "$WORKER" ]; then
  echo "==> migrations (brings an older dump up to this code's schema)"
  # A one-off container from the worker's own image and settings: works whether or not the worker is running.
  NET="$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$DB" | cut -d' ' -f1)"
  ENVF="$(mktemp)"; trap 'rm -f "$ENVF"' EXIT
  docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$WORKER" | grep -E '^(DATABASE_URL|MIGRATIONS_DIR|TOWNS_DIR|DATA_DIR)=' > "$ENVF"
  docker run --rm --network "$NET" --env-file "$ENVF" --entrypoint towndigest "$(docker inspect -f '{{.Config.Image}}' "$WORKER")" migrate
fi

echo "==> starting"
# What was running before; on a brand-new stack (nothing running yet) start every container of the stack.
for c in ${WAS_RUNNING:-$ALL}; do [ "$c" = "$DB" ] || docker start "$c" >/dev/null; done
echo "done. Check /admin (sign in with an editor from the old site) and the Overview tab."
