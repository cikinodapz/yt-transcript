from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import httpx
import yt_dlp


DEFAULT_THUMBNAIL_TEMPLATE = "https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
OEMBED_URL_TEMPLATE = "https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={video_id}&format=json"


@dataclass(frozen=True)
class VideoMetadata:
    title: str
    channel: str
    thumbnail_url: str
    duration_seconds: int


def default_thumbnail_url(video_id: str) -> str:
    return DEFAULT_THUMBNAIL_TEMPLATE.format(video_id=video_id)


def _fetch_via_yt_dlp(video_id: str) -> VideoMetadata | None:
    url = f"https://www.youtube.com/watch?v={video_id}"
    ydl_opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "extract_flat": False,
        "noplaylist": True,
        "socket_timeout": 8,
        "retries": 1,
        "ignore_no_formats_error": True,
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=False)
    except Exception:
        return None

    if not isinstance(info, dict):
        return None

    title = str(info.get("title") or "").strip()
    channel = str(info.get("channel") or info.get("uploader") or "").strip()
    raw_duration = info.get("duration")
    duration_seconds = int(round(float(raw_duration))) if isinstance(raw_duration, (int, float)) and raw_duration > 0 else 0

    if not title and not channel and duration_seconds == 0:
        return None

    return VideoMetadata(
        title=title or f"YouTube Video ({video_id})",
        channel=channel or "Unknown Channel",
        thumbnail_url=default_thumbnail_url(video_id),
        duration_seconds=duration_seconds,
    )


def _fetch_via_oembed(video_id: str) -> VideoMetadata | None:
    oembed_url = OEMBED_URL_TEMPLATE.format(video_id=video_id)
    try:
        with httpx.Client(timeout=5.0, follow_redirects=True) as client:
            resp = client.get(oembed_url)
            if resp.status_code != 200:
                return None
            data = resp.json()
    except Exception:
        return None

    if not isinstance(data, dict):
        return None

    title = str(data.get("title") or "").strip()
    channel = str(data.get("author_name") or "").strip()
    if not title and not channel:
        return None

    return VideoMetadata(
        title=title or f"YouTube Video ({video_id})",
        channel=channel or "Unknown Channel",
        thumbnail_url=default_thumbnail_url(video_id),
        duration_seconds=0,
    )


def fetch_video_metadata(video_id: str) -> VideoMetadata:
    """
    Fetch video title, channel, thumbnail URL, and duration_seconds.
    Tries yt-dlp first; falls back to YouTube oEmbed API if yt-dlp fails/times out.
    Always returns a valid VideoMetadata object so metadata failures never block transcript extraction.
    """
    meta = _fetch_via_yt_dlp(video_id)
    if meta is not None:
        return meta

    oembed_meta = _fetch_via_oembed(video_id)
    if oembed_meta is not None:
        return oembed_meta

    return VideoMetadata(
        title=f"YouTube Video ({video_id})",
        channel="Unknown Channel",
        thumbnail_url=default_thumbnail_url(video_id),
        duration_seconds=0,
    )
