# Shared by backup.sh and restore.sh. Finds the stack by its Docker Compose labels, so it works the same for a
# `docker compose up` checkout, Dockhand, Portainer or Dockge: no compose file or .env is needed here.

die() { echo "$*" >&2; exit 1; }

# resolve_stack: sets PROJECT, DB, WORKER, PGU, PGD, DATA_SRC
resolve_stack() {
  command -v docker >/dev/null || die "docker is not installed here"
  if [ -z "${PROJECT:-}" ]; then PROJECT="${MYTOWN_PROJECT:-}"; fi
  if [ -z "$PROJECT" ]; then
    local found n
    found="$(docker ps -a --filter label=com.docker.compose.service=worker --format '{{.Label "com.docker.compose.project"}}' | sort -u)"
    n="$(printf '%s\n' "$found" | grep -c . || true)"
    if [ "$n" = 1 ]; then PROJECT="$found"
    else die "which stack? use --project NAME (found: ${found:-none}). \`docker ps --format '{{.Label \"com.docker.compose.project\"}}' | sort -u\` lists them."
    fi
  fi
  DB="$(svc_id db)"; WORKER="$(svc_id worker)"
  [ -n "$DB" ] || die "no db container in stack '$PROJECT' (deploy the stack first)"
  [ "$(docker inspect -f '{{.State.Running}}' "$DB")" = true ] || die "the db container is not running (start it first)"
  PGU="$(docker exec "$DB" printenv POSTGRES_USER)"; PGD="$(docker exec "$DB" printenv POSTGRES_DB)"
  docker exec "$DB" pg_isready -U "$PGU" -q || die "database is not ready"
  DATA_SRC=""
  local c
  for c in "$WORKER" "$(svc_id ocr)" "$(svc_id mcp)"; do
    [ -n "$c" ] || continue
    DATA_SRC="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Source}}{{end}}{{end}}' "$c")"
    [ -n "$DATA_SRC" ] && break
  done
  echo "stack: $PROJECT   database: $PGD   files: ${DATA_SRC:-unknown}"
}

# svc_id SERVICE -> first container id of that service in the stack (running or not)
svc_id() {
  docker ps -aq --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.service=$1" | head -1
}
stack_ids() { docker ps -aq --filter "label=com.docker.compose.project=$PROJECT"; }

# The data folder must be the real share, not an empty folder left behind by an unmounted one.
# The marker is a file named .mounted that you create once, on the share: touch /mnt/.../data/.mounted
# strict: refuse (a copy of files would be wrong); warn: carry on (the files are not touched)
guard_data() {
  local mode="$1"
  [ "${NO_GUARD:-0}" = 1 ] && return 0
  [ -n "$DATA_SRC" ] || { [ "$mode" = strict ] && die "cannot tell where the data folder is"; return 0; }
  if [ ! -e "$DATA_SRC/.mounted" ]; then
    local msg="$DATA_SRC/.mounted is missing: the share may not be mounted. If it is, create the marker once: touch '$DATA_SRC/.mounted' (or pass --no-guard)."
    if [ "$mode" = strict ]; then die "$msg"; else echo "WARNING: $msg" >&2; fi
  fi
}

# Warn about writable mounts in the stack that a backup does not copy (anything but /data and the database folder).
warn_unbacked_state() {
  local c name out odd=""
  for c in $(stack_ids); do
    name="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}}' "$c")"
    out="$(docker inspect -f '{{range .Mounts}}{{if .RW}}{{.Destination}}|{{.Type}}|{{.Source}}{{"\n"}}{{end}}{{end}}' "$c")"
    while IFS='|' read -r dest typ src; do
      [ -n "$dest" ] || continue
      case "$dest" in /data|/var/lib/postgresql/data) continue;; esac
      odd="$odd  - $name: $typ $src -> $dest"$'\n'
    done <<< "$out"
  done
  if [ -n "$odd" ]; then
    echo "WARNING: the stack has writable state this backup does not copy:" >&2
    printf '%s' "$odd" >&2
    echo "  Add it to scripts/backup.sh, or confirm it is disposable." >&2
  fi
}
