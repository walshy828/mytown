#!/usr/bin/env bash
# Back up the Town Dashboard: the Postgres database and the data/ folder (raw documents, work files).
# Works on a running stack of any kind (docker compose, Dockhand, Portainer): it finds the containers by label,
# so it needs no compose file or .env. Code and towns/*.yaml are in git; secrets (.env / Dockhand variables) are NOT backed up.
#
#   scripts/backup.sh -o /mnt/share/mytown-backups              # database + a mirror of the data folder
#   scripts/backup.sh --db-only -o /mnt/share/mytown-backups    # database only (use when the files live on a share you back up)
#   scripts/backup.sh --project mytown ...                      # which stack, if more than one (MYTOWN_PROJECT works too)
#   scripts/backup.sh --to user@host:/srv/mytown-backups        # then copy the result to another machine (rsync over ssh)
#   scripts/backup.sh --pause                                   # stop worker + ocr while it runs (ends a run in progress)
#   scripts/backup.sh --keep 14                                 # keep the 14 newest dumps (default 7)
#   scripts/backup.sh --no-guard                                # skip the .mounted marker check
#
# Result:  <out>/db-YYYYmmdd-HHMMSS.dump  <out>/db-latest.dump (link)  <out>/data/ (rsync mirror)  <out>/MANIFEST.txt
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; . "$HERE/lib.sh"

umask 077   # a dump holds the editors' password hashes: readable by its owner only
OUT="./backups"; REMOTE=""; DO_DATA=1; PAUSE=0; KEEP=7; PROJECT=""; NO_GUARD=0
while [ $# -gt 0 ]; do
  case "$1" in
    -o|--out) OUT="$2"; shift 2;;
    --to) REMOTE="$2"; shift 2;;
    --db-only|--no-data) DO_DATA=0; shift;;
    --pause) PAUSE=1; shift;;
    --keep) KEEP="$2"; shift 2;;
    --project) PROJECT="$2"; shift 2;;
    --no-guard) NO_GUARD=1; shift;;
    -h|--help) sed -n '2,15p' "$0"; exit 0;;
    *) die "unknown option: $1";;
  esac
done

resolve_stack
[ "$DO_DATA" = 1 ] && guard_data strict || guard_data warn
warn_unbacked_state

PAUSED=""
restart() { for c in $PAUSED; do docker start "$c" >/dev/null || true; done; }
trap restart EXIT
if [ "$PAUSE" = 1 ]; then
  for s in worker ocr; do
    c="$(svc_id "$s")"
    if [ -n "$c" ] && [ "$(docker inspect -f '{{.State.Running}}' "$c")" = true ]; then docker stop "$c" >/dev/null; PAUSED="$PAUSED $c"; fi
  done
fi

mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"; DUMP="$OUT/db-$STAMP.dump"
echo "==> database -> $DUMP"
if ! docker exec "$DB" pg_dump -U "$PGU" -d "$PGD" -Fc --no-owner > "$DUMP.part"; then rm -f "$DUMP.part"; die "pg_dump failed"; fi
# A dump that pg_restore can't read is not a backup: check it before keeping it.
docker exec -i "$DB" pg_restore -l < "$DUMP.part" >/dev/null || { rm -f "$DUMP.part"; die "dump failed its check"; }
mv "$DUMP.part" "$DUMP"; ln -sf "$(basename "$DUMP")" "$OUT/db-latest.dump"
echo "    $(du -h "$DUMP" | cut -f1)"
ls -1t "$OUT"/db-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f "$old"; done

if [ "$DO_DATA" = 1 ]; then
  echo "==> files $DATA_SRC/ -> $OUT/data/"
  mkdir -p "$OUT/data"
  rsync -a --delete --exclude '*.part' --exclude '*.tmp' "$DATA_SRC/" "$OUT/data/"
fi

{ echo "backup $STAMP"; echo "stack $PROJECT, database $PGD ($(docker exec "$DB" postgres --version | tr -d '\r'))"
  echo "migrations: $(docker exec "$DB" psql -U "$PGU" -d "$PGD" -At -c 'select count(*) || chr(32) || max(name) from schema_migrations' 2>/dev/null || echo unknown)"
  echo "git $(git -C "$HERE" rev-parse --short HEAD 2>/dev/null || echo none)"; } > "$OUT/MANIFEST.txt"

if [ -n "$REMOTE" ]; then echo "==> copy to $REMOTE"; rsync -a --delete "$OUT/" "$REMOTE/"; fi
echo "done: $OUT"
