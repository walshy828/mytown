"""Town config (towns/<slug>.yaml) and process settings."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, ConfigDict, Field


class Branding(BaseModel):
    site_title: str
    primary_color: str = "#1f3a5f"
    accent_color: str | None = None
    logo: str | None = None
    disclaimer: str


class Schedule(BaseModel):
    ingest_cron: str = "17 5 * * *"
    digest_cron: str | None = None


class HttpPolicy(BaseModel):
    min_interval_seconds: float = 2.0
    retries: int = 4


class Board(BaseModel):
    name: str
    aliases: list[str] = Field(default_factory=list)
    priority: int = 3


class Source(BaseModel):
    """Common source fields; adapter-specific keys are kept in `options`."""
    model_config = ConfigDict(extra="allow")
    id: str
    type: str
    enabled: bool = True

    @property
    def options(self) -> dict[str, Any]:
        return dict(self.model_extra or {})


class Town(BaseModel):
    slug: str
    name: str
    state: str
    timezone: str
    branding: Branding
    schedule: Schedule = Schedule()
    http: HttpPolicy = HttpPolicy()
    sources: list[Source]
    boards: dict[str, Board] = Field(default_factory=dict)
    explainer_pack: str | None = None

    def source(self, source_id: str) -> Source:
        for s in self.sources:
            if s.id == source_id:
                return s
        raise KeyError(f"{self.slug}: no source {source_id!r}")


class Settings(BaseModel):
    database_url: str
    data_dir: Path
    towns_dir: Path
    migrations_dir: Path
    worker_api_token: str | None = None
    ntfy_url: str | None = None
    ntfy_token: str | None = None
    ntfy_topic_logs: str = "lab_logs"
    ntfy_topic_alerts: str = "lab_alerts"
    ntfy_topic_digest: str = "town_digest"
    web_url: str | None = None

    @classmethod
    def from_env(cls) -> "Settings":
        root = Path(__file__).resolve().parents[2]  # repo root when run from source
        _load_dotenv(root / ".env")
        env = os.environ

        def path(var: str, default: Path) -> Path:
            # Relative paths in .env are relative to the repo root, not the current directory.
            p = Path(env.get(var) or default)
            return (p if p.is_absolute() else root / p).resolve()

        return cls(
            database_url=env.get("DATABASE_URL", "postgresql://towndigest:change-me@localhost:5433/towndigest"),
            data_dir=path("DATA_DIR", Path("data")),
            towns_dir=path("TOWNS_DIR", Path("towns")),
            migrations_dir=path("MIGRATIONS_DIR", Path("db/migrations")),
            worker_api_token=env.get("WORKER_API_TOKEN") or None,
            ntfy_url=env.get("NTFY_URL") or None,
            ntfy_token=env.get("NTFY_TOKEN") or None,
            ntfy_topic_logs=env.get("NTFY_TOPIC_LOGS", "lab_logs"),
            ntfy_topic_alerts=env.get("NTFY_TOPIC_ALERTS", "lab_alerts"),
            ntfy_topic_digest=env.get("NTFY_TOPIC_DIGEST", "town_digest"),
            web_url=env.get("WEB_URL") or None,
        )


def _load_dotenv(path: Path) -> None:
    """Minimal .env loader (doesn't override real environment variables)."""
    if not path.is_file():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = v.strip()
        if v[:1] in ('"', "'"):
            v = v.strip(v[0]) if v.endswith(v[0]) else v[1:].split(v[0], 1)[0]
        else:   # a comment after the value, as Docker Compose reads the same file
            v = "" if v.startswith("#") else v.split(" #", 1)[0].rstrip()
        os.environ.setdefault(k.strip(), v)


def load_town(path: Path) -> Town:
    return Town.model_validate(yaml.safe_load(path.read_text()))


def load_towns(towns_dir: Path) -> dict[str, Town]:
    towns = {}
    for p in sorted(towns_dir.glob("*.yaml")):
        t = load_town(p)
        if t.slug != p.stem:
            raise ValueError(f"{p.name}: slug {t.slug!r} must match the file name")
        towns[t.slug] = t
    return towns
