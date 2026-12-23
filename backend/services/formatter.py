from __future__ import annotations

import html
from typing import Iterable

from models.schemas import TranscriptSegment, TranscriptStats


def clean_verbatim_text(text: str) -> str:
    """
    Strict verbatim technical cleaning ONLY (0% word alteration):
    - Decode HTML entities (e.g., &#39; -> ', &quot; -> ", &amp; -> &)
    - Normalize internal \\r/\\n and multiple whitespace into single spaces.
    - Never rewrites, paraphrases, corrects grammar, or strips non-speech tags like [Music].
    """
    return " ".join(html.unescape(text).split())


def format_timestamp(start_seconds: float) -> str:
    """
    Format segment start time in seconds:
    - s = max(0, int(start_seconds))
    - s < 3600  -> M:SS (e.g. 0:00, 0:02, 12:48)
    - s >= 3600 -> H:MM:SS (e.g. 1:00:05)
    """
    s = max(0, int(start_seconds))
    if s < 3600:
        return f"{s // 60}:{s % 60:02d}"
    return f"{s // 3600}:{(s % 3600) // 60:02d}:{s % 60:02d}"


def compute_duration_from_segments(segments: Iterable[TranscriptSegment]) -> int:
    max_end = 0.0
    for seg in segments:
        end = max(0.0, float(seg.start)) + max(0.0, float(seg.duration))
        if end > max_end:
            max_end = end
    return int(round(max_end))


def calculate_stats(
    segments: list[TranscriptSegment],
    duration_seconds: int,
) -> TranscriptStats:
    segment_count = len(segments)
    word_count = sum(len(seg.text.split()) for seg in segments)

    effective_duration = duration_seconds if duration_seconds > 0 else compute_duration_from_segments(segments)
    if word_count > 0 and effective_duration > 0:
        estimated_wpm = int(round((word_count * 60.0) / effective_duration))
    else:
        estimated_wpm = 0

    return TranscriptStats(
        segment_count=segment_count,
        word_count=word_count,
        estimated_wpm=estimated_wpm,
    )
