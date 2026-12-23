from __future__ import annotations

import pytest

from models.schemas import TranscriptSegment
from services.formatter import (
    calculate_stats,
    clean_verbatim_text,
    compute_duration_from_segments,
    format_timestamp,
)


@pytest.mark.parametrize(
    "seconds,expected",
    [
        (-5.2, "0:00"),
        (0.0, "0:00"),
        (0.9, "0:00"),
        (2.4, "0:02"),
        (59.99, "0:59"),
        (60.0, "1:00"),
        (768.7, "12:48"),
        (3599.9, "59:59"),
        (3600.0, "1:00:00"),
        (3605.4, "1:00:05"),
        (6322.8, "1:45:22"),
        (14400.0, "4:00:00"),
    ],
)
def test_format_timestamp(seconds: float, expected: str) -> None:
    assert format_timestamp(seconds) == expected


def test_clean_verbatim_text_decodes_html_and_normalizes_whitespace_only() -> None:
    raw = "So,  I&#39;m\nreally\r\n&quot;excited&quot; &amp; gonna   tell you guys [Music]   [Applause] "
    cleaned = clean_verbatim_text(raw)
    # 0% word alteration: slang ("gonna"), punctuation, casing, and non-speech tags stay intact
    assert cleaned == 'So, I\'m really "excited" & gonna tell you guys [Music] [Applause]'


def test_clean_verbatim_text_preserves_fillers_and_non_speech_tags() -> None:
    raw = "uh, um...\n\tyou know, [Laughter] I ain&#39;t   changing nothing!"
    assert clean_verbatim_text(raw) == "uh, um... you know, [Laughter] I ain't changing nothing!"


def test_calculate_stats_and_wpm() -> None:
    segments = [
        TranscriptSegment(start=0.0, duration=30.0, timestamp="0:00", text="one two three four five"),
        TranscriptSegment(start=30.0, duration=30.0, timestamp="0:30", text="six seven eight nine ten"),
    ]
    # 10 words over 60 seconds = 10 WPM
    stats = calculate_stats(segments, duration_seconds=60)
    assert stats.segment_count == 2
    assert stats.word_count == 10
    assert stats.estimated_wpm == 10


def test_calculate_stats_matches_plan_example() -> None:
    # 2145 words over 912 seconds -> 141.118 -> 141 WPM
    text = " ".join(["word"] * 2145)
    segments = [TranscriptSegment(start=0.0, duration=912.0, timestamp="0:00", text=text)]
    stats = calculate_stats(segments, duration_seconds=912)
    assert stats.word_count == 2145
    assert stats.estimated_wpm == 141


def test_calculate_stats_fallback_duration_from_segments() -> None:
    segments = [
        TranscriptSegment(start=0.0, duration=15.0, timestamp="0:00", text="hello world from podcast"),
        TranscriptSegment(start=15.0, duration=15.0, timestamp="0:15", text="shadowing practice every day"),
    ]
    assert compute_duration_from_segments(segments) == 30
    stats = calculate_stats(segments, duration_seconds=0)
    assert stats.word_count == 8
    assert stats.estimated_wpm == 16
