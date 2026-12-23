from __future__ import annotations

import pytest

from services import metadata as metadata_service
from services.metadata import VideoMetadata, fetch_video_metadata


def test_fetch_metadata_prefers_yt_dlp(monkeypatch: pytest.MonkeyPatch) -> None:
    expected = VideoMetadata(
        title="TED Talk",
        channel="TED",
        thumbnail_url="https://i.ytimg.com/vi/UF8uR6Z6KLc/hqdefault.jpg",
        duration_seconds=904,
    )
    monkeypatch.setattr(metadata_service, "_fetch_via_yt_dlp", lambda vid: expected)
    monkeypatch.setattr(
        metadata_service,
        "_fetch_via_oembed",
        lambda vid: pytest.fail("oEmbed should not be called when yt-dlp succeeds"),
    )

    assert fetch_video_metadata("UF8uR6Z6KLc") == expected


def test_fetch_metadata_falls_back_to_oembed(monkeypatch: pytest.MonkeyPatch) -> None:
    oembed_meta = VideoMetadata(
        title="Fallback Title",
        channel="Fallback Channel",
        thumbnail_url="https://i.ytimg.com/vi/UF8uR6Z6KLc/hqdefault.jpg",
        duration_seconds=0,
    )
    monkeypatch.setattr(metadata_service, "_fetch_via_yt_dlp", lambda vid: None)
    monkeypatch.setattr(metadata_service, "_fetch_via_oembed", lambda vid: oembed_meta)

    assert fetch_video_metadata("UF8uR6Z6KLc") == oembed_meta


def test_fetch_metadata_graceful_default_when_both_fail(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(metadata_service, "_fetch_via_yt_dlp", lambda vid: None)
    monkeypatch.setattr(metadata_service, "_fetch_via_oembed", lambda vid: None)

    result = fetch_video_metadata("UF8uR6Z6KLc")
    assert result.title == "YouTube Video (UF8uR6Z6KLc)"
    assert result.channel == "Unknown Channel"
    assert result.thumbnail_url == "https://i.ytimg.com/vi/UF8uR6Z6KLc/hqdefault.jpg"
    assert result.duration_seconds == 0
