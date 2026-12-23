from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import pytest
from youtube_transcript_api._errors import IpBlocked, TranscriptsDisabled

from models.schemas import TrackInfo
from services import transcript as transcript_service
from services.transcript import (
    TranscriptUnavailableError,
    UpstreamYouTubeError,
    fetch_transcript,
    select_track,
)


@dataclass
class FakeSnippet:
    text: str
    start: float
    duration: float


class FakeTrack:
    def __init__(self, code: str, name: str, is_generated: bool, snippets: list[Any]) -> None:
        self.language_code = code
        self.language = name
        self.is_generated = is_generated
        self._snippets = snippets

    def fetch(self) -> list[Any]:
        return self._snippets


def test_select_track_priority_manual_over_auto() -> None:
    tracks = [
        TrackInfo(code="en", name="English (auto-generated)", is_generated=True),
        TrackInfo(code="en-US", name="English (United States)", is_generated=False),
        TrackInfo(code="es", name="Spanish", is_generated=False),
    ]
    chosen = select_track(tracks, lang="en", prefer_manual=True)
    assert chosen is not None
    assert chosen.code == "en-US"
    assert chosen.is_generated is False


def test_select_track_exact_lang_beats_regional() -> None:
    tracks = [
        TrackInfo(code="en-GB", name="English (UK)", is_generated=False),
        TrackInfo(code="en", name="English", is_generated=False),
    ]
    chosen = select_track(tracks, lang="en", prefer_manual=True)
    assert chosen is not None
    assert chosen.code == "en"


def test_select_track_prefer_auto_when_prefer_manual_false() -> None:
    tracks = [
        TrackInfo(code="en", name="English", is_generated=False),
        TrackInfo(code="en", name="English (auto-generated)", is_generated=True),
    ]
    chosen = select_track(tracks, lang="en", prefer_manual=False)
    assert chosen is not None
    assert chosen.is_generated is True


def test_select_track_falls_back_to_first_manual_then_auto() -> None:
    tracks_with_manual = [
        TrackInfo(code="fr", name="French (auto-generated)", is_generated=True),
        TrackInfo(code="id", name="Indonesian", is_generated=False),
    ]
    chosen = select_track(tracks_with_manual, lang="en", prefer_manual=True)
    assert chosen is not None
    assert chosen.code == "id"
    assert chosen.is_generated is False

    tracks_auto_only = [
        TrackInfo(code="ja", name="Japanese (auto-generated)", is_generated=True),
    ]
    chosen_auto = select_track(tracks_auto_only, lang="en", prefer_manual=True)
    assert chosen_auto is not None
    assert chosen_auto.code == "ja"
    assert chosen_auto.is_generated is True


def test_fetch_transcript_keeps_unlimited_segments_and_verbatim(monkeypatch: pytest.MonkeyPatch) -> None:
    # Simulate a long 3+ hour transcript with 1200 snippets, HTML entities, newlines, and [Music]
    snippets = [
        FakeSnippet(
            text=f"Line &#39;{i}&#39;\n[Music] &amp; verbatim",
            start=float(i * 10),
            duration=9.5,
        )
        for i in range(1200)
    ]
    tracks = [
        FakeTrack("en", "English (auto-generated)", True, [FakeSnippet("auto text", 0.0, 2.0)]),
        FakeTrack("en", "English", False, snippets),
        FakeTrack("es", "Spanish", False, [FakeSnippet("hola", 0.0, 2.0)]),
    ]
    monkeypatch.setattr(transcript_service, "_list_transcripts", lambda vid: tracks)

    result = fetch_transcript("dQw4w9WgXcQ", lang="en", prefer_manual=True)
    assert result.language == "en"
    assert result.source_type == "manual"
    assert len(result.available_tracks) == 3
    assert len(result.segments) == 1200
    assert result.segments[0].timestamp == "0:00"
    assert result.segments[0].text == "Line '0' [Music] & verbatim"
    assert result.segments[360].timestamp == "1:00:00"
    assert result.segments[-1].timestamp == "3:19:50"


def test_fetch_transcript_maps_disabled_to_404_error(monkeypatch: pytest.MonkeyPatch) -> None:
    def raise_disabled(vid: str) -> list[Any]:
        raise TranscriptsDisabled(vid)

    monkeypatch.setattr(transcript_service, "_list_transcripts", raise_disabled)
    with pytest.raises(TranscriptUnavailableError):
        fetch_transcript("dQw4w9WgXcQ")


def test_fetch_transcript_maps_ip_blocked_to_502_error(monkeypatch: pytest.MonkeyPatch) -> None:
    def raise_blocked(vid: str) -> list[Any]:
        raise IpBlocked(vid)

    monkeypatch.setattr(transcript_service, "_list_transcripts", raise_blocked)
    with pytest.raises(UpstreamYouTubeError):
        fetch_transcript("dQw4w9WgXcQ")
