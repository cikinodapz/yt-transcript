from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import main as main_module
from models.schemas import TrackInfo, TranscriptSegment
from services.cache import TranscriptCache
from services.metadata import VideoMetadata
from services.transcript import (
    ExtractedTranscript,
    TranscriptUnavailableError,
    UpstreamYouTubeError,
)


def _make_client(tmp_path: Path) -> TestClient:
    app = main_module.create_app(cache=TranscriptCache(cache_dir=tmp_path))
    return TestClient(app)


def test_health_endpoint(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


@pytest.mark.parametrize(
    "origin",
    [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "https://yt-transcript.ext-ompe.workers.dev",
    ],
)
def test_cors_headers_allowed_origins(tmp_path: Path, origin: str) -> None:
    client = _make_client(tmp_path)
    resp = client.options(
        "/api/transcript",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == origin


def test_cors_headers_extra_env_origins(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CORS_ALLOW_ORIGINS", "https://custom.example.com/, https://other.dev")
    client = _make_client(tmp_path)
    resp = client.options(
        "/api/transcript",
        headers={
            "Origin": "https://custom.example.com",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "https://custom.example.com"


def test_transcript_invalid_url_returns_400(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    for bad in ("", "https://example.com/watch?v=dQw4w9WgXcQ", "bad-id"):
        resp = client.post("/api/transcript", json={"url": bad})
        assert resp.status_code == 400
        assert "detail" in resp.json()


def test_transcript_unavailable_returns_404(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_fetch(*args, **kwargs):
        raise TranscriptUnavailableError("Subtitles disabled")

    monkeypatch.setattr(main_module, "fetch_transcript", fake_fetch)
    monkeypatch.setattr(
        main_module,
        "fetch_video_metadata",
        lambda vid: VideoMetadata("T", "C", f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg", 60),
    )

    client = _make_client(tmp_path)
    resp = client.post("/api/transcript", json={"url": "https://youtu.be/dQw4w9WgXcQ"})
    assert resp.status_code == 404
    assert "Subtitles disabled" in resp.json()["detail"]


def test_transcript_upstream_error_returns_502(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_fetch(*args, **kwargs):
        raise UpstreamYouTubeError("YouTube blocked request")

    monkeypatch.setattr(main_module, "fetch_transcript", fake_fetch)
    monkeypatch.setattr(
        main_module,
        "fetch_video_metadata",
        lambda vid: VideoMetadata("T", "C", f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg", 60),
    )

    client = _make_client(tmp_path)
    resp = client.post("/api/transcript", json={"url": "https://youtu.be/dQw4w9WgXcQ"})
    assert resp.status_code == 502
    assert "YouTube blocked request" in resp.json()["detail"]


def test_transcript_end_to_end_caching_history_and_delete(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fetch_calls = {"count": 0}

    def fake_fetch(video_id: str, lang: str = "en", prefer_manual: bool = True) -> ExtractedTranscript:
        fetch_calls["count"] += 1
        return ExtractedTranscript(
            language="en",
            language_name="English",
            source_type="manual",
            available_tracks=[
                TrackInfo(code="en", name="English", is_generated=False),
                TrackInfo(code="en", name="English (auto-generated)", is_generated=True),
            ],
            segments=[
                TranscriptSegment(start=0.0, duration=2.4, timestamp="0:00", text="Hello everyone [Music]"),
                TranscriptSegment(start=2.4, duration=3.6, timestamp="0:02", text="welcome to English shadowing"),
            ],
        )

    monkeypatch.setattr(main_module, "fetch_transcript", fake_fetch)
    monkeypatch.setattr(
        main_module,
        "fetch_video_metadata",
        lambda vid: VideoMetadata(
            title="Easy English Podcast",
            channel="Easy English",
            thumbnail_url=f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
            duration_seconds=0,  # forces duration fallback from last segment (2.4 + 3.6 = 6s)
        ),
    )

    client = _make_client(tmp_path)

    # 1. First request fetches live and saves to cache
    r1 = client.post(
        "/api/transcript",
        json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=15s"},
    )
    assert r1.status_code == 200
    body1 = r1.json()
    assert body1["video_id"] == "dQw4w9WgXcQ"
    assert body1["title"] == "Easy English Podcast"
    assert body1["channel"] == "Easy English"
    assert body1["thumbnail_url"] == "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"
    assert body1["duration_seconds"] == 6
    assert body1["language"] == "en"
    assert body1["language_name"] == "English"
    assert body1["source_type"] == "manual"
    assert body1["cached"] is False
    assert body1["stats"] == {"segment_count": 2, "word_count": 7, "estimated_wpm": 70}
    assert body1["segments"][0]["text"] == "Hello everyone [Music]"
    assert fetch_calls["count"] == 1

    # 2. Second request serves from cache without calling fetch_transcript again
    r2 = client.post("/api/transcript", json={"url": "dQw4w9WgXcQ"})
    assert r2.status_code == 200
    assert r2.json()["cached"] is True
    assert fetch_calls["count"] == 1

    # 3. force_refresh bypasses cache
    r3 = client.post(
        "/api/transcript",
        json={"url": "https://youtu.be/dQw4w9WgXcQ", "force_refresh": True},
    )
    assert r3.status_code == 200
    assert r3.json()["cached"] is False
    assert fetch_calls["count"] == 2

    # 4. History lists the extracted video
    hist = client.get("/api/history")
    assert hist.status_code == 200
    items = hist.json()["items"]
    assert len(items) == 1
    assert items[0]["video_id"] == "dQw4w9WgXcQ"
    assert items[0]["word_count"] == 7
    assert items[0]["segment_count"] == 2
    assert items[0]["estimated_wpm"] == 70

    # 5. Delete removes cached files
    delete_resp = client.delete("/api/history/dQw4w9WgXcQ")
    assert delete_resp.status_code == 200
    assert delete_resp.json() == {"deleted": True, "video_id": "dQw4w9WgXcQ"}

    # 6. Deleting again returns 404
    delete_again = client.delete("/api/history/dQw4w9WgXcQ")
    assert delete_again.status_code == 404

    # 7. History is empty
    assert client.get("/api/history").json() == {"items": []}
