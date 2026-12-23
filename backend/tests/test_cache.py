from __future__ import annotations

from pathlib import Path

from models.schemas import TrackInfo, TranscriptResponse, TranscriptSegment, TranscriptStats
from services.cache import TranscriptCache
from services.transcript import select_track


def _sample_response(
    video_id: str = "dQw4w9WgXcQ",
    language: str = "en",
    language_name: str = "English",
    source_type: str = "manual",
    extracted_at: str = "2026-12-23T08:50:00Z",
    available_tracks: list[TrackInfo] | None = None,
) -> TranscriptResponse:
    tracks = available_tracks or [
        TrackInfo(code="en", name="English", is_generated=False),
        TrackInfo(code="en", name="English (auto-generated)", is_generated=True),
    ]
    return TranscriptResponse(
        video_id=video_id,
        title=f"Title {video_id}",
        channel="Test Channel",
        thumbnail_url=f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
        duration_seconds=120,
        language=language,
        language_name=language_name,
        source_type=source_type,  # type: ignore[arg-type]
        cached=False,
        extracted_at=extracted_at,
        available_tracks=tracks,
        stats=TranscriptStats(segment_count=2, word_count=10, estimated_wpm=120),
        segments=[
            TranscriptSegment(start=0.0, duration=2.0, timestamp="0:00", text="Hello everyone here"),
            TranscriptSegment(start=2.0, duration=3.0, timestamp="0:02", text="welcome to English shadowing"),
        ],
    )


def test_cache_save_read_and_filename_format(tmp_path: Path) -> None:
    cache = TranscriptCache(cache_dir=tmp_path)
    resp = _sample_response()
    saved_path = cache.save(resp)

    assert saved_path.name == "dQw4w9WgXcQ__en__manual.json"
    assert saved_path.is_file()

    hit = cache.get_for_request("dQw4w9WgXcQ", lang="en", prefer_manual=True, track_selector=select_track)
    assert hit is not None
    assert hit.cached is True
    assert hit.video_id == "dQw4w9WgXcQ"
    assert hit.segments[0].text == "Hello everyone here"

    # Requesting auto_generated when only manual is cached must miss so YouTube can be queried
    miss = cache.get_for_request("dQw4w9WgXcQ", lang="en", prefer_manual=False, track_selector=select_track)
    assert miss is None


def test_cache_hits_auto_only_video_when_prefer_manual_true(tmp_path: Path) -> None:
    cache = TranscriptCache(cache_dir=tmp_path)
    auto_only = _sample_response(
        source_type="auto_generated",
        available_tracks=[TrackInfo(code="en", name="English (auto-generated)", is_generated=True)],
    )
    cache.save(auto_only)

    hit = cache.get_for_request("dQw4w9WgXcQ", lang="en", prefer_manual=True, track_selector=select_track)
    assert hit is not None
    assert hit.cached is True
    assert hit.source_type == "auto_generated"


def test_cache_history_ordering_and_delete(tmp_path: Path) -> None:
    cache = TranscriptCache(cache_dir=tmp_path)
    cache.save(_sample_response(video_id="aaaaaaaaaaa", extracted_at="2026-12-23T08:00:00Z"))
    cache.save(_sample_response(video_id="bbbbbbbbbbb", extracted_at="2026-12-23T09:00:00Z"))
    cache.save(
        _sample_response(
            video_id="aaaaaaaaaaa",
            source_type="auto_generated",
            extracted_at="2026-12-23T10:00:00Z",
        )
    )

    history = cache.list_history()
    assert [item.video_id for item in history] == ["aaaaaaaaaaa", "bbbbbbbbbbb"]
    assert history[0].source_type == "auto_generated"

    # Delete removes all cached track files for aaaaaaaaaaa
    assert cache.delete_video("aaaaaaaaaaa") is True
    assert cache.delete_video("aaaaaaaaaaa") is False
    assert list(tmp_path.glob("aaaaaaaaaaa__*__*.json")) == []
    assert [item.video_id for item in cache.list_history()] == ["bbbbbbbbbbb"]
