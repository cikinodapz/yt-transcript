from __future__ import annotations

import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import main as main_module
from models.schemas import (
    TrackInfo,
    TranscriptResponse,
    TranscriptSegment,
    TranscriptStats,
    WhisperStatusResponse,
)
from services import whisper_service
from services.cache import TranscriptCache
from services.metadata import VideoMetadata
from services.transcript import select_track
from services.whisper_service import WhisperTranscriptionResult


def _make_client(tmp_path: Path) -> TestClient:
    app = main_module.create_app(cache=TranscriptCache(cache_dir=tmp_path))
    return TestClient(app)


def test_select_track_prefers_whisper_english_over_non_english_fallback() -> None:
    tracks = [
        TrackInfo(code="en", name="English (Whisper AI)", is_generated=True, source_type="whisper_ai"),
        TrackInfo(code="id", name="Indonesian", is_generated=False, source_type="manual"),
        TrackInfo(code="es", name="Spanish", is_generated=False, source_type="manual"),
    ]
    chosen = select_track(tracks, lang="en", prefer_manual=True)
    assert chosen is not None
    assert chosen.code == "en"
    assert chosen.resolved_source_type() == "whisper_ai"

    # Explicit request for Indonesian still selects Indonesian manual
    chosen_id = select_track(tracks, lang="id", prefer_manual=True)
    assert chosen_id is not None
    assert chosen_id.code == "id"
    assert chosen_id.resolved_source_type() == "manual"


def test_select_track_manual_english_still_beats_whisper_english() -> None:
    tracks = [
        TrackInfo(code="en", name="English (Whisper AI)", is_generated=True, source_type="whisper_ai"),
        TrackInfo(code="en", name="English", is_generated=False, source_type="manual"),
    ]
    chosen = select_track(tracks, lang="en", prefer_manual=True)
    assert chosen is not None
    assert chosen.resolved_source_type() == "manual"

    # Explicit prefer_source="whisper_ai" selects Whisper AI
    chosen_ai = select_track(tracks, lang="en", prefer_manual=True, prefer_source="whisper_ai")
    assert chosen_ai is not None
    assert chosen_ai.resolved_source_type() == "whisper_ai"


def test_cache_merges_whisper_and_youtube_tracks(tmp_path: Path) -> None:
    cache = TranscriptCache(cache_dir=tmp_path)
    id_resp = TranscriptResponse(
        video_id="0ZQxBX6t1TQ",
        title="Nightcore Song",
        channel="Nightcore",
        thumbnail_url="https://i.ytimg.com/vi/0ZQxBX6t1TQ/hqdefault.jpg",
        duration_seconds=165,
        language="id",
        language_name="Indonesian",
        source_type="manual",
        cached=False,
        extracted_at="2026-12-23T03:00:00Z",
        available_tracks=[
            TrackInfo(code="id", name="Indonesian", is_generated=False),
            TrackInfo(code="es", name="Spanish", is_generated=False),
        ],
        stats=TranscriptStats(segment_count=1, word_count=4, estimated_wpm=120),
        segments=[TranscriptSegment(start=0.0, duration=2.0, timestamp="0:00", text="baru musik bro sabar")],
    )
    whisper_resp = TranscriptResponse(
        video_id="0ZQxBX6t1TQ",
        title="Nightcore Song",
        channel="Nightcore",
        thumbnail_url="https://i.ytimg.com/vi/0ZQxBX6t1TQ/hqdefault.jpg",
        duration_seconds=165,
        language="en",
        language_name="English (Whisper AI)",
        source_type="whisper_ai",
        cached=False,
        extracted_at="2026-12-23T03:05:00Z",
        available_tracks=[
            TrackInfo(code="en", name="English (Whisper AI)", is_generated=True, source_type="whisper_ai"),
            TrackInfo(code="id", name="Indonesian", is_generated=False, source_type="manual"),
            TrackInfo(code="es", name="Spanish", is_generated=False, source_type="manual"),
        ],
        stats=TranscriptStats(segment_count=1, word_count=5, estimated_wpm=120),
        segments=[TranscriptSegment(start=0.0, duration=2.0, timestamp="0:00", text="Always do it on my own")],
    )
    cache.save(id_resp)
    cache.save(whisper_resp)

    # Requesting English hits Whisper AI cache instead of Indonesian
    hit_en = cache.get_for_request("0ZQxBX6t1TQ", lang="en", prefer_manual=True, track_selector=select_track)
    assert hit_en is not None
    assert hit_en.cached is True
    assert hit_en.language == "en"
    assert hit_en.source_type == "whisper_ai"
    assert len(hit_en.available_tracks) == 3

    # Switching to Indonesian hits Indonesian cache while keeping Whisper AI visible in available_tracks
    hit_id = cache.get_for_request("0ZQxBX6t1TQ", lang="id", prefer_manual=True, track_selector=select_track)
    assert hit_id is not None
    assert hit_id.cached is True
    assert hit_id.language == "id"
    assert any(t.resolved_source_type() == "whisper_ai" for t in hit_id.available_tracks)


def test_whisper_status_and_transcribe_job_flow(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_status = WhisperStatusResponse(
        available=True,
        device="cuda",
        compute_type="int8_float16",
        model_name="small.en",
        gpu_name="NVIDIA GeForce RTX 3050 Laptop GPU",
    )
    monkeypatch.setattr(main_module, "get_whisper_status", lambda: fake_status)
    monkeypatch.setattr(whisper_service, "get_whisper_status", lambda: fake_status)
    monkeypatch.setattr(
        whisper_service,
        "list_available_tracks_safe",
        lambda vid: [TrackInfo(code="id", name="Indonesian", is_generated=False, source_type="manual")],
    )
    monkeypatch.setattr(
        whisper_service,
        "fetch_video_metadata",
        lambda vid: VideoMetadata(
            title="Nightcore – NEFFEX - Grateful",
            channel="Nightcore Zodiac",
            thumbnail_url=f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
            duration_seconds=165,
        ),
    )

    def fake_transcribe(video_id: str, lang: str = "en", on_progress=None) -> WhisperTranscriptionResult:
        if on_progress:
            on_progress("transcribing", 60, "Transcribing English audio…")
        return WhisperTranscriptionResult(
            language="en",
            language_name="English (Whisper AI)",
            segments=[
                TranscriptSegment(start=10.5, duration=2.5, timestamp="0:10", text="Always do it on my own"),
                TranscriptSegment(start=13.0, duration=3.0, timestamp="0:13", text="so I gotta get through it"),
            ],
            duration_seconds=165,
            title="Nightcore – NEFFEX - Grateful",
            channel="Nightcore Zodiac",
            device="cuda",
            model_name="small.en",
        )

    monkeypatch.setattr(whisper_service, "transcribe_video_with_whisper", fake_transcribe)

    client = _make_client(tmp_path)

    # 1. Status endpoint reports GPU
    status_resp = client.get("/api/whisper/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["device"] == "cuda"

    # 2. Invalid URL returns 400
    bad = client.post("/api/whisper/transcribe", json={"url": "not-a-youtube-url"})
    assert bad.status_code == 400

    # 3. Start Whisper transcription job and poll until completed
    start = client.post(
        "/api/whisper/transcribe",
        json={"url": "https://www.youtube.com/watch?v=0ZQxBX6t1TQ", "lang": "en"},
    )
    assert start.status_code == 200
    job_id = start.json()["job_id"]

    job_data = start.json()
    for _ in range(40):
        if job_data["status"] in ("completed", "failed"):
            break
        time.sleep(0.05)
        job_data = client.get(f"/api/whisper/jobs/{job_id}").json()

    assert job_data["status"] == "completed"
    assert job_data["progress"] == 100
    result = job_data["result"]
    assert result["language"] == "en"
    assert result["source_type"] == "whisper_ai"
    assert result["segments"][0]["text"] == "Always do it on my own"
    assert any(t["code"] == "id" for t in result["available_tracks"])
    assert any(t["source_type"] == "whisper_ai" for t in result["available_tracks"])

    # 4. Subsequent /api/transcript request for English hits cached Whisper AI immediately!
    cached_resp = client.post(
        "/api/transcript",
        json={"url": "https://www.youtube.com/watch?v=0ZQxBX6t1TQ", "lang": "en"},
    )
    assert cached_resp.status_code == 200
    cached_body = cached_resp.json()
    assert cached_body["cached"] is True
    assert cached_body["language"] == "en"
    assert cached_body["source_type"] == "whisper_ai"
