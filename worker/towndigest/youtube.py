"""Thin wrapper around yt-dlp: list a channel tab, get one video's details, fetch one caption track.

Text only — never downloads video or audio.
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass

log = logging.getLogger(__name__)


class CaptionsRateLimited(RuntimeError):
    """YouTube answered 429; stop for this run and retry later."""


@dataclass
class ListedVideo:
    id: str
    title: str
    duration: int | None
    live_status: str | None


@dataclass
class VideoDetails:
    id: str
    title: str
    duration: int | None
    upload_date: str | None          # YYYYMMDD
    release_timestamp: int | None
    caption_lang: str | None         # chosen track, e.g. "en" (manual) or "en-orig" (auto)
    caption_kind: str | None         # manual | auto
    caption_url: str | None          # json3 URL
    embeddable: bool | None = None   # False = YouTube won't play it on other sites


def choose_caption(info: dict) -> tuple[str | None, str | None, str | None]:
    """Prefer human captions in English, then the original auto-captions, then translated auto 'en'."""
    def json3(formats):
        for f in formats or []:
            if f.get("ext") == "json3":
                return f.get("url")
        return None

    manual = {k: v for k, v in (info.get("subtitles") or {}).items() if k.startswith("en") and k != "live_chat"}
    for lang in sorted(manual, key=lambda k: (k != "en", k)):
        if url := json3(manual[lang]):
            return lang, "manual", url
    auto = info.get("automatic_captions") or {}
    for lang in ("en-orig", "en", "en-US"):
        if lang in auto and (url := json3(auto[lang])):
            return lang, "auto", url
    return None, None, None


class YtDlpClient:
    def __init__(self):
        import yt_dlp

        self._yt_dlp = yt_dlp
        self._ydl = yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "skip_download": True, "noprogress": True,
                                      "sleep_interval_requests": 1})

    def close(self):
        self._ydl.close()

    def list_tab(self, channel_url: str, tab: str, limit: int) -> list[ListedVideo]:
        with self._yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "extract_flat": "in_playlist",
                                     "playlist_items": f"1:{limit}", "skip_download": True,
                                     "sleep_interval_requests": 1}) as y:
            info = y.extract_info(f"{channel_url.rstrip('/')}/{tab}", download=False)
        return [ListedVideo(e["id"], e.get("title") or "", e.get("duration"), e.get("live_status"))
                for e in (info.get("entries") or []) if e.get("id")]

    def details(self, video_id: str) -> VideoDetails:
        info = self._ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=False, process=False)
        lang, kind, url = choose_caption(info)
        return VideoDetails(video_id, info.get("title") or "", info.get("duration"), info.get("upload_date"),
                            info.get("release_timestamp") or info.get("timestamp"), lang, kind, url,
                            info.get("playable_in_embed"))

    def caption_json3(self, url: str) -> dict:
        try:
            with self._ydl.urlopen(url) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            if "429" in str(e):
                raise CaptionsRateLimited(str(e)) from e
            raise
