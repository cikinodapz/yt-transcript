from __future__ import annotations

import pytest

from services.youtube_parser import InvalidYouTubeURLError, extract_video_id, is_valid_video_id


@pytest.mark.parametrize(
    "raw_input,expected",
    [
        ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("http://youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=42s", "dQw4w9WgXcQ"),
        ("https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RD12345", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/watch?list=PL123&v=AbC-_12345z&index=2&si=xyz", "AbC-_12345z"),
        ("https://youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://youtu.be/dQw4w9WgXcQ?si=abcdef123&t=120", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/shorts/9bZkp7q19f0", "9bZkp7q19f0"),
        ("https://www.youtube.com/shorts/9bZkp7q19f0?feature=share", "9bZkp7q19f0"),
        ("https://www.youtube.com/live/jfKfPfyJRdk?si=liveparam", "jfKfPfyJRdk"),
        ("https://www.youtube.com/embed/dQw4w9WgXcQ?start=10", "dQw4w9WgXcQ"),
        ("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/v/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("  dQw4w9WgXcQ  ", "dQw4w9WgXcQ"),
    ],
)
def test_extract_video_id_valid(raw_input: str, expected: str) -> None:
    assert extract_video_id(raw_input) == expected
    assert is_valid_video_id(expected)


@pytest.mark.parametrize(
    "bad_input",
    [
        "",
        "   ",
        "not-a-url",
        "tooShort12",
        "tooLongVideoId123",
        "https://vimeo.com/12345678901",
        "https://example.com/watch?v=dQw4w9WgXcQ",
        "https://evil-youtube.com/watch?v=dQw4w9WgXcQ",
        "https://www.youtube.com/",
        "https://www.youtube.com/@TED",
        "https://www.youtube.com/playlist?list=PL1234567890",
        "https://www.youtube.com/watch?v=short",
        "https://www.youtube.com/shorts/invalid!id!",
        "ftp://www.youtube.com/watch?v=dQw4w9WgXcQ",
    ],
)
def test_extract_video_id_invalid(bad_input: str) -> None:
    with pytest.raises(InvalidYouTubeURLError):
        extract_video_id(bad_input)
