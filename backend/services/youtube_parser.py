from __future__ import annotations

import re
from urllib.parse import parse_qs, urlparse

VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")

ALLOWED_YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
}

SHORT_HOSTS = {
    "youtu.be",
    "www.youtu.be",
}

PATH_PREFIXES = ("shorts", "live", "embed", "v")


class InvalidYouTubeURLError(ValueError):
    """Raised when a string is not a valid YouTube video URL or 11-char video ID."""


def is_valid_video_id(video_id: str) -> bool:
    return bool(VIDEO_ID_RE.fullmatch(video_id))


def extract_video_id(url_or_id: str) -> str:
    """
    Extract and validate an 11-character YouTube video ID from:
      - youtube.com/watch?v=<id> (www, m, music, bare)
      - youtu.be/<id>
      - youtube.com/shorts/<id>
      - youtube.com/live/<id>
      - youtube.com/embed/<id>
      - youtube.com/v/<id>
      - youtube-nocookie.com/embed/<id>
      - raw 11-char video ID
    """
    if not isinstance(url_or_id, str):
        raise InvalidYouTubeURLError("Invalid YouTube URL: input must be a string.")

    raw = url_or_id.strip()
    if not raw:
        raise InvalidYouTubeURLError("Invalid YouTube URL: URL cannot be empty.")

    # Raw 11-character video ID
    if is_valid_video_id(raw):
        return raw

    # Prepend scheme if user pasted a schemeless URL like "youtube.com/watch?v=..." or "youtu.be/..."
    candidate = raw
    if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", candidate):
        if any(
            candidate.lower().startswith(prefix)
            for prefix in (
                "youtube.com/",
                "www.youtube.com/",
                "m.youtube.com/",
                "music.youtube.com/",
                "youtu.be/",
                "www.youtu.be/",
                "youtube-nocookie.com/",
                "www.youtube-nocookie.com/",
            )
        ):
            candidate = f"https://{candidate}"
        else:
            raise InvalidYouTubeURLError(
                "Invalid YouTube URL. Please provide a valid YouTube link or 11-character video ID."
            )

    parsed = urlparse(candidate)
    if parsed.scheme not in ("http", "https"):
        raise InvalidYouTubeURLError("Invalid YouTube URL: only http and https links are supported.")

    host = (parsed.hostname or "").lower()
    path_parts = [part for part in parsed.path.split("/") if part]

    video_id: str | None = None

    if host in SHORT_HOSTS:
        if path_parts:
            video_id = path_parts[0]
    elif host in ALLOWED_YOUTUBE_HOSTS:
        if path_parts and path_parts[0] == "watch":
            qs = parse_qs(parsed.query)
            v_values = qs.get("v")
            if v_values:
                video_id = v_values[0]
        elif len(path_parts) >= 2 and path_parts[0] in PATH_PREFIXES:
            video_id = path_parts[1]
        elif not path_parts:
            qs = parse_qs(parsed.query)
            v_values = qs.get("v")
            if v_values:
                video_id = v_values[0]
    else:
        raise InvalidYouTubeURLError(
            f"Invalid YouTube URL: unsupported host '{host or 'unknown'}'."
        )

    if not video_id or not is_valid_video_id(video_id):
        raise InvalidYouTubeURLError(
            "Invalid YouTube URL: could not extract a valid 11-character video ID."
        )

    return video_id
