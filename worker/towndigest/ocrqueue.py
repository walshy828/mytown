"""The read queue: downloaded files waiting for text extraction (OCR for scanned pages).

Mostly PDFs; Word and PowerPoint files are turned into one first (office.py) and that PDF is kept as original.pdf
beside the page images, so page numbers and slide pictures work. The queue's file name always ends in .pdf.

The documents source downloads kept catalog files at the town site's pace and calls `enqueue`. OCR workers
(`towndigest ocr-worker`, the `ocr` service in docker-compose) take jobs with `claim`, which uses
`FOR UPDATE SKIP LOCKED` so any number of workers can share the queue, and store each result as a document.

A claimed job carries a lease that the worker renews as pages finish. If a worker dies, its lease runs out and
the next `claim` takes the job again, up to MAX_ATTEMPTS times.

  towndigest ocr-worker [--jobs 2] [--page-threads 3] [--once]
"""
from __future__ import annotations

import logging
import os
import signal
import socket
import threading
import time
from pathlib import Path

from . import catalog, db
from .config import Settings
from .office import as_pdf
from .textutil import extract_pdf, page_image_dir, write_raw

log = logging.getLogger(__name__)

MAX_ATTEMPTS = 3
LEASE = "15 minutes"           # renewed after every page; a 120 s page timeout x 2 tools fits many times over
HIGH_VALUE_PRIORITY = 10
FIRST_PRIORITY = 20            # files the town just linked from a News Flash post
IDLE_POLL_SECONDS = 5


def queue_path(town_slug: str, content_hash: str) -> str:
    """Where a downloaded PDF waits, relative to DATA_DIR."""
    return f"{town_slug}/raw/queue/{content_hash[:16]}.pdf"


def enqueue(conn, data_dir: Path, town_slug: str, *, source_id: str, ref_source: str, ref_item_id: int, data: bytes,
            content_hash: str, url: str, content_type: str | None, title: str, high_value: bool, meta: dict,
            first: bool = False) -> int:
    """Save the PDF and queue it; mark the catalog row 'queued'. Returns the job id (the open one, if already queued)."""
    rel = queue_path(town_slug, content_hash)
    path = data_dir / rel
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".part")
        tmp.write_bytes(data)
        tmp.replace(path)
    row = conn.execute(
        """INSERT INTO ocr_jobs (town_slug, source_id, ref_source, ref_item_id, pdf_path, content_hash, url, content_type,
                                 bytes, title, high_value, meta, priority)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
           ON CONFLICT (town_slug, ref_source, ref_item_id) WHERE status IN ('queued', 'running') DO NOTHING
           RETURNING id""",
        (town_slug, source_id, ref_source, ref_item_id, rel, content_hash, url, content_type, len(data), title,
         high_value, db.Jsonb(meta), FIRST_PRIORITY if first else HIGH_VALUE_PRIORITY if high_value else 0)).fetchone()
    if row is None:
        row = conn.execute("""SELECT id FROM ocr_jobs WHERE town_slug=%s AND ref_source=%s AND ref_item_id=%s
                               AND status IN ('queued', 'running')""", (town_slug, ref_source, ref_item_id)).fetchone()
    conn.execute("""UPDATE doc_catalog SET fetch_status='queued', fetch_note=NULL, fetched_at=now()
                     WHERE town_slug=%s AND source=%s AND item_id=%s""", (town_slug, ref_source, ref_item_id))
    return row["id"]


def claim(conn, worker: str) -> dict | None:
    """Take the next job: queued ones by priority, or a running one whose worker stopped renewing its lease."""
    _give_up_on_dead_jobs(conn)
    row = conn.execute(
        f"""UPDATE ocr_jobs SET status='running', worker=%s, attempts=attempts+1, started_at=now(),
                   lease_until=now() + interval '{LEASE}', pages_done=NULL, pages_total=NULL, error=NULL
             WHERE id = (SELECT id FROM ocr_jobs
                          WHERE (status='queued' OR (status='running' AND lease_until < now())) AND attempts < %s
                          ORDER BY priority DESC, id LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING *""", (worker, MAX_ATTEMPTS)).fetchone()
    conn.commit()
    return row


def _give_up_on_dead_jobs(conn) -> None:
    """A job whose lease ran out on its last attempt is a failure (it probably kills its worker)."""
    rows = conn.execute(
        """UPDATE ocr_jobs SET status='error', error=coalesce(error, 'worker stopped while reading (lease expired)'),
                  finished_at=now(), worker=NULL
            WHERE status='running' AND lease_until < now() AND attempts >= %s
        RETURNING town_slug, ref_source, ref_item_id, error, pdf_path""", (MAX_ATTEMPTS,)).fetchall()
    for r in rows:
        _catalog_failed(conn, r["town_slug"], r["ref_source"], r["ref_item_id"], r["error"])
    conn.commit()


def release(conn, worker: str) -> int:
    """Put this worker's running jobs back in the queue (on shutdown), without counting the attempt."""
    n = conn.execute("""UPDATE ocr_jobs SET status='queued', worker=NULL, lease_until=NULL,
                               attempts=greatest(attempts-1, 0)
                         WHERE status='running' AND worker=%s""", (worker,)).rowcount
    conn.commit()
    return n


def process(conn, data_dir: Path, job: dict, *, page_threads: int = 1) -> str:
    """Read one claimed job and store the document. Returns read | linked | error (| requeued)."""
    slug, h = job["town_slug"], job["content_hash"]
    pdf = data_dir / job["pdf_path"]
    try:
        # Another source (or another catalog row) may have stored the same file since this one was queued.
        prev = conn.execute("SELECT id FROM documents WHERE town_slug=%s AND content_hash=%s ORDER BY id LIMIT 1",
                            (slug, h)).fetchone()
        if prev:
            conn.execute("""UPDATE doc_catalog SET document_id=%s, fetch_status='linked', fetch_note=%s, fetched_at=now()
                             WHERE town_slug=%s AND source=%s AND item_id=%s""",
                         (prev["id"], "same file already stored", slug, job["ref_source"], job["ref_item_id"]))
            _finish(conn, job, "done")
            _drop(pdf, conn, job)
            return "linked"

        data, converted = as_pdf(job["content_type"], pdf.read_bytes())
        last = [0.0]

        def progress(done: int, total: int) -> None:
            if time.monotonic() - last[0] < 2 and done < total:
                return
            last[0] = time.monotonic()
            conn.execute(f"""UPDATE ocr_jobs SET pages_done=%s, pages_total=%s, lease_until=now() + interval '{LEASE}'
                              WHERE id=%s""", (done, total, job["id"]))
            conn.commit()

        text = extract_pdf(data, image_dir=page_image_dir(data_dir, slug, h), high_value=job["high_value"],
                           page_threads=page_threads, progress=progress)
        meta = job["meta"] or {}
        extra = text.meta(data_dir)
        if converted:   # the site's own file is not a PDF: keep the one the page numbers belong to
            kept = page_image_dir(data_dir, slug, h) / "original.pdf"
            kept.parent.mkdir(parents=True, exist_ok=True)
            kept.write_bytes(data)
            extra |= {"converted_from": converted, "original_pdf": str(kept.relative_to(data_dir))}
        path = write_raw(data_dir, slug, f"catalog/{job['ref_source']}/{job['ref_item_id']}_{h[:8]}.txt", text.text,
                         {"title": job["title"], "source_url": job["url"], **meta})
        doc_id, _ = db.upsert_document(
            conn, slug, source_id=job["source_id"], kind="catalog_doc",
            external_key=f"catalog:{job['ref_source']}:{job['ref_item_id']}", url=job["url"], content_hash=h,
            body=text.text, title=job["title"], content_type=job["content_type"], bytes_=job["bytes"], text_path=path,
            meta={"catalog": meta, "high_value": job["high_value"], **extra})
        conn.execute("""UPDATE doc_catalog SET document_id=%s, fetch_status='read', fetch_note=NULL,
                               fetch_tries=fetch_tries+1, fetched_at=now()
                         WHERE town_slug=%s AND source=%s AND item_id=%s""",
                     (doc_id, slug, job["ref_source"], job["ref_item_id"]))
        if job["ref_source"] == "documentcenter":
            catalog.settle_copies(conn, slug, job["ref_item_id"])
            catalog.date_from_post(conn, slug, job["ref_item_id"])
        conn.execute("UPDATE ocr_jobs SET pages_total=coalesce(pages_total, %s) WHERE id=%s", (len(text.pages), job["id"]))
        _finish(conn, job, "done")
        _drop(pdf, conn, job)
        return "read"
    except Exception as e:  # noqa: BLE001 - a broken file must not stop the worker
        conn.rollback()
        msg = f"{type(e).__name__}: {e}"[:500]
        log.warning("ocr job %s (%s) failed: %s", job["id"], job["title"], msg)
        if job["attempts"] >= MAX_ATTEMPTS or isinstance(e, FileNotFoundError):
            conn.execute("UPDATE ocr_jobs SET status='error', error=%s, finished_at=now(), worker=NULL WHERE id=%s",
                         (msg, job["id"]))
            _catalog_failed(conn, slug, job["ref_source"], job["ref_item_id"], msg)
            conn.commit()
            return "error"
        conn.execute("""UPDATE ocr_jobs SET status='queued', error=%s, worker=NULL, lease_until=NULL WHERE id=%s""",
                     (msg, job["id"]))
        conn.commit()
        return "requeued"


def _finish(conn, job: dict, status: str) -> None:
    conn.execute("UPDATE ocr_jobs SET status=%s, finished_at=now(), worker=NULL, lease_until=NULL WHERE id=%s",
                 (status, job["id"]))
    conn.commit()


def _drop(pdf: Path, conn, job: dict) -> None:
    """Delete the queued PDF unless another open job still needs it (same file, two catalog rows).
    Must-read files keep a copy beside their page images (original.pdf), written by extract_pdf."""
    other = conn.execute("""SELECT 1 FROM ocr_jobs WHERE pdf_path=%s AND id<>%s AND status IN ('queued', 'running')""",
                         (job["pdf_path"], job["id"])).fetchone()
    if not other:
        pdf.unlink(missing_ok=True)


def _catalog_failed(conn, slug: str, ref_source: str, item_id: int, msg: str | None) -> None:
    # Already tried MAX_ATTEMPTS times here: don't download it again (fetch_tries at the cap).
    conn.execute("""UPDATE doc_catalog SET fetch_status='error', fetch_note=%s, fetch_tries=greatest(fetch_tries+1, %s),
                           fetched_at=now()
                     WHERE town_slug=%s AND source=%s AND item_id=%s""", (msg, MAX_ATTEMPTS, slug, ref_source, item_id))


# ---------------- the worker loop ----------------

def run_worker(settings: Settings, *, jobs: int = 2, page_threads: int = 3, once: bool = False,
               stop: threading.Event | None = None) -> dict:
    """Run `jobs` reader threads, each taking one job at a time and OCR'ing up to `page_threads` pages at once.
    With `once`, return when the queue is empty. Otherwise run until SIGTERM/SIGINT (or `stop` is set)."""
    stop = stop or threading.Event()
    host = os.environ.get("HOSTNAME") or socket.gethostname()
    counts: dict[str, int] = {}
    lock = threading.Lock()

    def loop(k: int) -> None:
        name = f"{host}/{k}"
        with db.connect(settings.database_url) as conn:
            _heartbeat(conn, name, None, page_threads)
            try:
                while not stop.is_set():
                    job = claim(conn, name)
                    if job is None:
                        if once:
                            return
                        _heartbeat(conn, name, None, page_threads)
                        stop.wait(IDLE_POLL_SECONDS)
                        continue
                    _heartbeat(conn, name, job["id"], page_threads)
                    log.info("%s: reading job %s, %s", name, job["id"], job["title"])
                    status = process(conn, settings.data_dir, job, page_threads=page_threads)
                    log.info("%s: job %s %s", name, job["id"], status)
                    with lock:
                        counts[status] = counts.get(status, 0) + 1
                    _heartbeat(conn, name, None, page_threads)
            finally:
                try:
                    release(conn, name)
                    conn.execute("DELETE FROM ocr_workers WHERE name=%s", (name,))
                    conn.commit()
                except Exception:  # noqa: BLE001 - shutting down; a lease expiry covers anything left
                    pass

    if threading.current_thread() is threading.main_thread() and not once:
        def on_signal(signum, _frame):
            log.info("ocr worker: signal %s, finishing up", signum)
            stop.set()
            _release_all(settings, host)   # the current pages are abandoned; their jobs go back in the queue
            raise SystemExit(0)
        signal.signal(signal.SIGTERM, on_signal)
        signal.signal(signal.SIGINT, on_signal)

    threads = [threading.Thread(target=loop, args=(k,), name=f"ocr-{k}", daemon=True) for k in range(max(1, jobs))]
    for t in threads:
        t.start()
    try:
        for t in threads:
            while t.is_alive():
                t.join(timeout=1)
    except SystemExit:
        pass
    return counts


def _release_all(settings: Settings, host: str) -> None:
    try:
        with db.connect(settings.database_url) as conn:
            conn.execute("""UPDATE ocr_jobs SET status='queued', worker=NULL, lease_until=NULL,
                                   attempts=greatest(attempts-1, 0)
                             WHERE status='running' AND worker LIKE %s""", (f"{host}/%",))
            conn.execute("DELETE FROM ocr_workers WHERE name LIKE %s", (f"{host}/%",))
            conn.commit()
    except Exception as e:  # noqa: BLE001
        log.warning("could not release jobs on shutdown: %s", e)


def _heartbeat(conn, name: str, job_id: int | None, page_threads: int) -> None:
    conn.execute("""INSERT INTO ocr_workers (name, heartbeat, job_id, page_threads) VALUES (%s, now(), %s, %s)
                    ON CONFLICT (name) DO UPDATE SET heartbeat=now(), job_id=EXCLUDED.job_id,
                                                     page_threads=EXCLUDED.page_threads""",
                 (name, job_id, page_threads))
    conn.commit()


def wait_for_schema(settings: Settings, timeout: float = 300) -> None:
    """The worker service applies migrations; an OCR worker started alongside waits until ocr_jobs exists."""
    deadline = time.monotonic() + timeout
    while True:
        try:
            with db.connect(settings.database_url) as conn:
                if conn.execute("SELECT to_regclass('public.ocr_jobs') AS t").fetchone()["t"]:
                    return
        except Exception as e:  # noqa: BLE001 - the database may still be starting
            log.info("waiting for the database: %s", e)
        if time.monotonic() > deadline:
            raise RuntimeError("ocr_jobs table not found; run `towndigest migrate`")
        time.sleep(3)
