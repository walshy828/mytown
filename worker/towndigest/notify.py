"""ntfy push notifications (notify.walshma.us requires a token on every publish)."""
from __future__ import annotations

import logging

import httpx

from .config import Settings

log = logging.getLogger(__name__)


def send(settings: Settings, topic: str, message: str, *, title: str | None = None,
         priority: int | None = None, tags: list[str] | None = None, click: str | None = None) -> bool:
    if not settings.ntfy_url or not settings.ntfy_token:
        log.info("ntfy not configured; would send to %s: %s", topic, message)
        return False
    headers = {"Authorization": f"Bearer {settings.ntfy_token}"}
    if title:
        headers["Title"] = title
    if priority:
        headers["Priority"] = str(priority)
    if tags:
        headers["Tags"] = ",".join(tags)
    if click:
        headers["Click"] = click
    try:
        r = httpx.post(f"{settings.ntfy_url.rstrip('/')}/{topic}", content=message.encode(), headers=headers, timeout=15)
        r.raise_for_status()
        return True
    except httpx.HTTPError as e:
        log.warning("ntfy publish to %s failed: %s", topic, e)
        return False
