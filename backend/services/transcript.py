from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from youtube_transcript_api import YouTubeTranscriptApi
from youtube_transcript_api._errors import (
    AgeRestricted,
    CouldNotRetrieveTranscript,
    InvalidVideoId,
    NoTranscriptFound,
    TranscriptsDisabled,
    VideoUnavailable,
    VideoUnplayable,
    YouTubeTranscriptApiException,
)

from models.schemas import SourceType, TrackInfo, TranscriptSegment
from services.formatter import clean_verbatim_text, format_timestamp
from services.youtube_parser import InvalidYouTubeURLError


class TranscriptUnavailableError(Exception):
    """Raised when subtitles are disabled or unavailable for a video (HTTP 404)."""


class UpstreamYouTubeError(Exception):
    """Raised when YouTube fails, rate-limits, blocks, or returns an unexpected upstream error (HTTP 502)."""


@dataclass(frozen=True)
class ExtractedTranscript:
    language: str
    language_name: str
    source_type: SourceType
    available_tracks: list[TrackInfo]
    segments: list[TranscriptSegment]


def _normalize_lang(code: str) -> str:
    return code.strip().lower().replace("_", "-")


def _match_track_by_lang(pool: list[TrackInfo], target_lang: str) -> TrackInfo | None:
    if not pool:
        return None
    req = _normalize_lang(target_lang)
    req_base = req.split("-")[0]

    # 1. Exact match (e.g. "en" == "en", "en-us" == "en-us")
    for track in pool:
        if _normalize_lang(track.code) == req:
            return track

    # 2. Regional variant of requested code (e.g. req "en" matches "en-US", "en-GB")
    prefix = f"{req}-"
    for track in pool:
        if _normalize_lang(track.code).startswith(prefix):
            return track

    # 3. Same base language (e.g. req "en-US" matches "en" or "en-GB")
    for track in pool:
        if _normalize_lang(track.code).split("-")[0] == req_base:
            return track

    return None


def select_track(
    available_tracks: list[TrackInfo],
    lang: str = "en",
    prefer_manual: bool = True,
    prefer_source: SourceType | None = None,
) -> TrackInfo | None:
    """
    Deterministic track selection priority:
    - If `prefer_source` is explicitly set (e.g. 'whisper_ai'), match that source first.
    - When prefer_manual=True:
        1. Manual caption matching `lang` (e.g., en, en-US, en-GB)
        2. Auto-generated caption matching `lang`
        3. Whisper AI track matching `lang`
        4. First available manual track
        5. First available auto-generated track
        6. First available whisper AI track
    - When prefer_manual=False:
        1. Auto-generated caption matching `lang`
        2. Manual caption matching `lang`
        3. Whisper AI track matching `lang`
        4. First available manual track
        5. First available auto-generated track
        6. First available whisper AI track
    """
    if not available_tracks:
        return None

    manual_tracks = [t for t in available_tracks if t.resolved_source_type() == "manual"]
    auto_tracks = [t for t in available_tracks if t.resolved_source_type() == "auto_generated"]
    whisper_tracks = [t for t in available_tracks if t.resolved_source_type() == "whisper_ai"]

    if prefer_source == "whisper_ai":
        matched_whisper = _match_track_by_lang(whisper_tracks, lang)
        if matched_whisper is not None:
            return matched_whisper

    if prefer_manual:
        selected = (
            _match_track_by_lang(manual_tracks, lang)
            or _match_track_by_lang(auto_tracks, lang)
            or _match_track_by_lang(whisper_tracks, lang)
        )
    else:
        selected = (
            _match_track_by_lang(auto_tracks, lang)
            or _match_track_by_lang(manual_tracks, lang)
            or _match_track_by_lang(whisper_tracks, lang)
        )

    if selected is not None:
        return selected

    if manual_tracks:
        return manual_tracks[0]
    if auto_tracks:
        return auto_tracks[0]
    if whisper_tracks:
        return whisper_tracks[0]
    return None


def _list_transcripts(video_id: str) -> list[Any]:
    """Compatible wrapper for youtube-transcript-api v1.x (and v0.6.x fallback)."""
    api = YouTubeTranscriptApi()
    if hasattr(api, "list"):
        transcript_list = api.list(video_id)
    else:
        transcript_list = YouTubeTranscriptApi.list_transcripts(video_id)  # type: ignore[attr-defined]
    return list(transcript_list)


def list_available_tracks_safe(video_id: str) -> list[TrackInfo]:
    """Best-effort list of YouTube caption tracks; returns [] if captions are disabled or unreachable."""
    try:
        raw_tracks = _list_transcripts(video_id)
    except Exception:
        return []
    ordered_raw_tracks = sorted(raw_tracks, key=lambda t: bool(t.is_generated))
    return [
        TrackInfo(
            code=str(t.language_code),
            name=str(t.language),
            is_generated=bool(t.is_generated),
            source_type="auto_generated" if bool(t.is_generated) else "manual",
        )
        for t in ordered_raw_tracks
    ]


def _snippet_to_segment(snippet: Any) -> TranscriptSegment | None:
    if hasattr(snippet, "text"):
        raw_text = snippet.text
        raw_start = snippet.start
        raw_duration = getattr(snippet, "duration", 0.0)
    elif isinstance(snippet, dict):
        raw_text = snippet.get("text", "")
        raw_start = snippet.get("start", 0.0)
        raw_duration = snippet.get("duration", 0.0)
    else:
        return None

    cleaned = clean_verbatim_text(str(raw_text))
    if not cleaned:
        return None

    start_val = max(0.0, float(raw_start))
    duration_val = max(0.0, float(raw_duration))

    return TranscriptSegment(
        start=round(start_val, 3),
        duration=round(duration_val, 3),
        timestamp=format_timestamp(start_val),
        text=cleaned,
    )


def fetch_transcript(
    video_id: str,
    lang: str = "en",
    prefer_manual: bool = True,
) -> ExtractedTranscript:
    """
    Fetch the complete, untruncated, strict-verbatim transcript from YouTube.
    Returns all available tracks along with the selected track's segments.
    """
    try:
        raw_tracks = _list_transcripts(video_id)
    except InvalidVideoId as exc:
        raise InvalidYouTubeURLError(f"Invalid YouTube video ID '{video_id}'.") from exc
    except (
        TranscriptsDisabled,
        NoTranscriptFound,
        VideoUnavailable,
        VideoUnplayable,
        AgeRestricted,
    ) as exc:
        raise TranscriptUnavailableError(
            f"Subtitles are disabled or unavailable for video '{video_id}'."
        ) from exc
    except (CouldNotRetrieveTranscript, YouTubeTranscriptApiException) as exc:
        raise UpstreamYouTubeError(
            f"Upstream YouTube transcript fetch failed: {exc}"
        ) from exc
    except Exception as exc:
        raise UpstreamYouTubeError(
            f"Unexpected error communicating with YouTube: {exc}"
        ) from exc

    if not raw_tracks:
        raise TranscriptUnavailableError(
            f"No subtitle tracks are available for video '{video_id}'."
        )

    # Order manual tracks first, then auto-generated, preserving YouTube's relative order
    ordered_raw_tracks = sorted(raw_tracks, key=lambda t: bool(t.is_generated))

    available_tracks: list[TrackInfo] = [
        TrackInfo(
            code=str(t.language_code),
            name=str(t.language),
            is_generated=bool(t.is_generated),
            source_type="auto_generated" if bool(t.is_generated) else "manual",
        )
        for t in ordered_raw_tracks
    ]

    selected_info = select_track(available_tracks, lang=lang, prefer_manual=prefer_manual)
    if selected_info is None:
        raise TranscriptUnavailableError(
            f"No subtitle tracks are available for video '{video_id}'."
        )

    selected_raw = next(
        (
            t
            for t in ordered_raw_tracks
            if str(t.language_code) == selected_info.code
            and bool(t.is_generated) == selected_info.is_generated
        ),
        ordered_raw_tracks[0],
    )

    try:
        fetched = selected_raw.fetch()
    except (
        TranscriptsDisabled,
        NoTranscriptFound,
        VideoUnavailable,
        VideoUnplayable,
        AgeRestricted,
    ) as exc:
        raise TranscriptUnavailableError(
            f"Selected subtitle track is unavailable for video '{video_id}'."
        ) from exc
    except (CouldNotRetrieveTranscript, YouTubeTranscriptApiException) as exc:
        raise UpstreamYouTubeError(
            f"Upstream YouTube transcript download failed: {exc}"
        ) from exc
    except Exception as exc:
        raise UpstreamYouTubeError(
            f"Unexpected error downloading YouTube transcript: {exc}"
        ) from exc

    segments: list[TranscriptSegment] = []
    for snippet in fetched:
        seg = _snippet_to_segment(snippet)
        if seg is not None:
            segments.append(seg)

    if not segments:
        raise TranscriptUnavailableError(
            f"Transcript track for video '{video_id}' contained no spoken segments."
        )

    source_type: SourceType = "auto_generated" if selected_info.is_generated else "manual"

    return ExtractedTranscript(
        language=selected_info.code,
        language_name=selected_info.name,
        source_type=source_type,
        available_tracks=available_tracks,
        segments=segments,
    )
