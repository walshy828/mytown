"""Postgres access: migrations, town/board sync, small helpers used by collectors."""
from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .boards import slugify
from .config import Town
from .notices import NO_MEETING_SQL, classify, sync_meeting
from .textutil import clean_text

log = logging.getLogger(__name__)


def connect(database_url: str) -> psycopg.Connection:
    return psycopg.connect(database_url, row_factory=dict_row)


def migrate(conn: psycopg.Connection, migrations_dir: Path) -> list[str]:
    """Apply db/migrations/*.sql in name order, once each."""
    conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())")
    done = {r["name"] for r in conn.execute("SELECT name FROM schema_migrations")}
    applied = []
    for f in sorted(migrations_dir.glob("*.sql")):
        if f.name in done:
            continue
        with conn.transaction():
            conn.execute(f.read_text())
            conn.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (f.name,))
        applied.append(f.name)
    conn.commit()
    return applied


def sync_town(conn: psycopg.Connection, town: Town, towns_dir: Path | None = None) -> None:
    """Upsert the town and its configured boards from the yaml; with towns_dir, also its goals file."""
    conn.execute(
        """INSERT INTO towns (slug, name, state, timezone, config) VALUES (%s,%s,%s,%s,%s)
           ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, state=EXCLUDED.state,
             timezone=EXCLUDED.timezone, config=EXCLUDED.config, updated_at=now()""",
        (town.slug, town.name, town.state, town.timezone, Jsonb(town.model_dump(mode="json"))),
    )
    for slug, b in town.boards.items():
        conn.execute(
            """INSERT INTO boards (town_slug, slug, name, aliases, priority, configured) VALUES (%s,%s,%s,%s,%s,true)
               ON CONFLICT (town_slug, slug) DO UPDATE SET name=EXCLUDED.name, aliases=EXCLUDED.aliases,
                 priority=EXCLUDED.priority, configured=true""",
            (town.slug, slug, b.name, b.aliases, b.priority),
        )
    if towns_dir is not None:
        from .goals import load_goals, sync_goals
        sync_goals(conn, town.slug, load_goals(towns_dir, town.slug))
        from . import town_meeting
        if town_meeting.yaml_path(towns_dir, town.slug).is_file():
            rep = town_meeting.load(conn, town.slug, towns_dir)
            if rep["errors"]:
                log.warning("town_meetings.yaml: %s", "; ".join(rep["errors"]))
    conn.commit()


# ---------- helpers used by collectors ----------

def ensure_board(conn, town_slug: str, slug: str, name: str, category: str | None = None) -> int:
    row = conn.execute(
        """INSERT INTO boards (town_slug, slug, name, category) VALUES (%s,%s,%s,%s)
           ON CONFLICT (town_slug, slug) DO UPDATE SET category = COALESCE(boards.category, EXCLUDED.category)
           RETURNING id""",
        (town_slug, slug, name, category),
    ).fetchone()
    return row["id"]


def upsert_meeting(conn, town_slug: str, board_id: int, meeting_date, *, title: str | None,
                   status: str, flags: list[str], video_urls: list[str], source_refs: dict[str, Any]) -> int:
    row = conn.execute(
        f"""INSERT INTO meetings (town_slug, board_id, meeting_date, title, status, flags, video_urls, source_refs)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
           ON CONFLICT (town_slug, board_id, meeting_date) DO UPDATE SET
             title = COALESCE(EXCLUDED.title, meetings.title),
             status = CASE WHEN {NO_MEETING_SQL} THEN 'canceled' ELSE EXCLUDED.status END,
             flags = (SELECT coalesce(array_agg(DISTINCT f), '{{}}') FROM unnest(meetings.flags || EXCLUDED.flags) f),
             video_urls = (SELECT coalesce(array_agg(DISTINCT v), '{{}}') FROM unnest(meetings.video_urls || EXCLUDED.video_urls) v),
             source_refs = meetings.source_refs || EXCLUDED.source_refs,
             updated_at = now()
           RETURNING id""",
        (town_slug, board_id, meeting_date, title, status, flags, video_urls, Jsonb(source_refs)),
    ).fetchone()
    return row["id"]


def get_document(conn, town_slug: str, external_key: str):
    return conn.execute(
        "SELECT id, content_hash, kind, meeting_id FROM documents WHERE town_slug=%s AND external_key=%s",
        (town_slug, external_key),
    ).fetchone()


def upsert_document(conn, town_slug: str, *, source_id: str, kind: str, external_key: str, url: str,
                    content_hash: str, body: str, title: str | None = None, meeting_id: int | None = None,
                    published_at=None, content_type: str | None = None, bytes_: int | None = None,
                    text_path: str | None = None, meta: dict | None = None) -> tuple[int, str]:
    """Insert or update a document. Returns (id, status) where status is new | changed | unchanged."""
    body = clean_text(body)
    title = clean_text(title) if title else title
    kind, found = classify(kind, body)   # a notice filed as minutes is not minutes
    meta = {**(meta or {}), **found}
    prev = get_document(conn, town_slug, external_key)
    if prev and prev["content_hash"] == content_hash:
        if meeting_id:
            conn.execute("UPDATE documents SET meeting_id=%s WHERE id=%s AND meeting_id IS NULL", (meeting_id, prev["id"]))
        return prev["id"], "unchanged"
    row = conn.execute(
        """INSERT INTO documents (town_slug, source_id, kind, external_key, meeting_id, title, url, published_at,
             content_hash, content_type, bytes, chars, text_path, body, meta)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
           ON CONFLICT (town_slug, external_key) DO UPDATE SET
             kind = CASE WHEN 'notice' IN (documents.kind, EXCLUDED.kind) THEN EXCLUDED.kind ELSE documents.kind END,
             meeting_id = COALESCE(EXCLUDED.meeting_id, documents.meeting_id), title = EXCLUDED.title,
             url = EXCLUDED.url, published_at = COALESCE(EXCLUDED.published_at, documents.published_at),
             fetched_at = now(), content_hash = EXCLUDED.content_hash, content_type = EXCLUDED.content_type,
             bytes = EXCLUDED.bytes, chars = EXCLUDED.chars, text_path = EXCLUDED.text_path,
             body = EXCLUDED.body, meta = documents.meta || EXCLUDED.meta
           RETURNING id""",
        (town_slug, source_id, kind, external_key, meeting_id, title, url, published_at, content_hash,
         content_type, bytes_, len(body), text_path, body, Jsonb(meta or {})),
    ).fetchone()
    if kind in ("notice", "minutes"):
        sync_meeting(conn, meeting_id or (prev and prev["meeting_id"]), restore=bool(prev and prev["kind"] == "notice"))
    return row["id"], ("changed" if prev else "new")


def close_interrupted_runs(conn) -> int:
    """At worker start, no run of its own can still be going: mark leftover 'running' rows as failed.
    A CLI run still going elsewhere sets its real status when it finishes, so this is safe for it too."""
    n = conn.execute(
        """UPDATE runs SET status='failed', finished_at=now(),
                  errors = errors || '[{"source": "worker", "error": "interrupted: the worker restarted during this run"}]'::jsonb
            WHERE status='running'""").rowcount
    conn.commit()
    return n


def get_state(conn, town_slug: str, source_id: str, key: str, default=None):
    row = conn.execute(
        "SELECT value FROM source_state WHERE town_slug=%s AND source_id=%s AND key=%s",
        (town_slug, source_id, key),
    ).fetchone()
    return row["value"] if row else default


def set_state(conn, town_slug: str, source_id: str, key: str, value) -> None:
    conn.execute(
        """INSERT INTO source_state (town_slug, source_id, key, value) VALUES (%s,%s,%s,%s)
           ON CONFLICT (town_slug, source_id, key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()""",
        (town_slug, source_id, key, Jsonb(value)),
    )


def board_index(conn, town_slug: str) -> dict[str, int]:
    """Map of lowercase name/alias/slug -> board id for name normalization."""
    idx: dict[str, int] = {}
    for r in conn.execute("SELECT id, slug, name, aliases FROM boards WHERE town_slug=%s", (town_slug,)):
        for n in [r["slug"], r["name"], *r["aliases"]]:
            idx[slugify(n)] = r["id"]
    return idx


def dumps(obj) -> str:
    return json.dumps(obj, default=str)
