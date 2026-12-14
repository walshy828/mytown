#!/usr/bin/env bash
# Back up the Town Dashboard: the Postgres database and the data/ folder (raw documents, work files).
# Code, towns/*.yaml and db/migrations are in git; .env is NOT backed up (it holds secrets: copy it by hand).
#
#   scripts/backup.sh                          # to ./backups/
#   scripts/backup.sh -o /mnt/nas/mytown       # to another folder
#   scripts/backup.sh --to user@host:/srv/mytown-backups   # then copy it to another machine (rsync over ssh)
#   scripts/backup.sh --no-data                # database only (fast; raw files change rarely)
#   scripts/backup.sh --pause                  # stop worker + ocr while it runs (ends a run in progress)
#   scripts/backup.sh --keep 14                # keep the 14 newest database dumps (default 7)
#
# Result:  <out>/db-YYYYmmdd-HHMMSS.dump   (pg_dump custom format, compressed)
#          <out>/db-latest.dump            (link to the newest dump)
#          <out>/data/                     (mirror of ./data; rsync only sends changes after the first run)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

OUT="$ROOT/backups"; REMOTE=""; DO_DATA=1; PAUSE=0; KEEP=7
while [ $# -gt 0 ]; do
  case "$1" in
    -o|--out) OUT="$2"; shift 2;;
    --to) REMOTE="$2"; shift 2;;
    --no-data) DO_DATA=0; shift;;
    --pause) PAUSE=1; shift;;
    --keep) KEEP="$2"; shift 2;;
    -h|--help) sed -n '2,17p' "$0"; exit 0;;
    *) echo "unknown option: $1" >&2; exit 2;;
  esac
done

[ -f .env ] || { echo "no .env in $ROOT" >&2; exit 1; }
set -a; . ./.env; set +a
PGU="${POSTGRES_USER:-towndigest}"; PGD="${POSTGRES_DB:-towndigest}"
DATA_SRC="${HOST_DATA_DIR:-$ROOT/data}"

docker compose exec -T db pg_isready -U "$PGU" -q || { echo "database container is not running (docker compose up -d db)" >&2; exit 1; }

# Warn when compose holds state this script does not copy: a named volume other than pgdata, or a bind mount
# of a host folder other than the data folder, the database folder (covered by pg_dump), config (:ro) or the migrations.
docker compose config --format json 2>/dev/null | python3 -I -c '
import json, sys
try: cfg = json.load(sys.stdin)
except Exception: sys.exit(0)
known_vols = {"pgdata"}
odd = set()
for v in cfg.get("volumes", {}) or {}:
    if v not in known_vols: odd.add("named volume " + v)
for name, svc in (cfg.get("services") or {}).items():
    for m in svc.get("volumes", []) or []:
        if m.get("type") == "volume" and m.get("source") not in known_vols:
            odd.add("%s: volume %s" % (name, m.get("source")))
        if m.get("type") == "bind" and not m.get("read_only") and m.get("target") not in ("/data", "/var/lib/postgresql/data"):
            odd.add("%s: bind %s -> %s" % (name, m.get("source"), m.get("target")))
if odd:
    print("WARNING: compose has state this backup does not copy:", file=sys.stderr)
    for o in sorted(odd): print("  - " + o, file=sys.stderr)
    print("  Add it to scripts/backup.sh, or confirm it is disposable.", file=sys.stderr)
' || true

PAUSED=()
restart() { for s in "${PAUSED[@]:-}"; do [ -n "$s" ] && docker compose start "$s" >/dev/null || true; done; }
trap restart EXIT
if [ "$PAUSE" = 1 ]; then
  for s in worker ocr; do
    if [ -n "$(docker compose ps -q --status running "$s")" ]; then docker compose stop "$s" >/dev/null; PAUSED+=("$s"); fi
  done
fi

mkdir -p "$OUT"
STAMP="$(date +%Y%m%d-%H%M%S)"
DUMP="$OUT/db-$STAMP.dump"
echo "==> database -> $DUMP"
if ! docker compose exec -T db pg_dump -U "$PGU" -d "$PGD" -Fc --no-owner > "$DUMP.part"; then
  rm -f "$DUMP.part"; echo "pg_dump failed" >&2; exit 1
fi
# A dump that pg_restore can't read is not a backup: check it before keeping it.
docker compose exec -T db pg_restore -l < "$DUMP.part" >/dev/null || { rm -f "$DUMP.part"; echo "dump failed its check" >&2; exit 1; }
mv "$DUMP.part" "$DUMP"
ln -sf "$(basename "$DUMP")" "$OUT/db-latest.dump"
echo "    $(du -h "$DUMP" | cut -f1)"

# keep the newest $KEEP dumps
ls -1t "$OUT"/db-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f "$old"; done

if [ "$DO_DATA" = 1 ]; then
  echo "==> files $DATA_SRC/ -> $OUT/data/"
  mkdir -p "$OUT/data"
  rsync -a --delete --exclude '*.part' --exclude '*.tmp' "$DATA_SRC/" "$OUT/data/"
fi

{ echo "backup $STAMP"; echo "database $PGD (postgres $(docker compose exec -T db postgres --version | tr -d '\r'))"
  echo "migrations $(ls db/migrations | wc -l | tr -d ' ') files, last $(ls db/migrations | tail -1)"
  echo "git $(git rev-parse --short HEAD 2>/dev/null || echo none)"; } > "$OUT/MANIFEST.txt"

if [ -n "$REMOTE" ]; then
  echo "==> copy to $REMOTE"
  rsync -a --delete "$OUT/" "$REMOTE/"
fi
echo "done: $OUT"
