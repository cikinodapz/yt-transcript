from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Callable

from models.schemas import HistoryItem, SourceType, TrackInfo, TranscriptResponse
from services.youtube_parser import is_valid_video_id

DEFAULT_CACHE_DIR = Path(__file__).resolve().parent.parent / "cache"
SAFE_TOKEN_RE = re.compile(r"[^A-Za-z0-9_-]+")


def _safe_token(value: str) -> str:
    cleaned = SAFE_TOKEN_RE.sub("_", value.strip())
    return cleaned or "unknown"


class TranscriptCache:
    """File-based JSON cache storing transcripts in `{video_id}__{lang}__{source_type}.json`."""

    def __init__(self, cache_dir: Path | None = None) -> None:
        self.cache_dir = Path(cache_dir) if cache_dir is not None else DEFAULT_CACHE_DIR
        self.cache_dir.mkdir(parents=True, exist_ok=True)

    def _build_path(self, video_id: str, lang: str, source_type: SourceType) -> Path:
        filename = f"{video_id}__{_safe_token(lang)}__{source_type}.json"
        return self.cache_dir / filename

    def _video_files(self, video_id: str) -> list[Path]:
        if not is_valid_video_id(video_id):
            return []
        if not self.cache_dir.exists():
            return []
        return sorted(self.cache_dir.glob(f"{video_id}__*__*.json"))

    def _read_response(self, path: Path) -> TranscriptResponse | None:
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            return TranscriptResponse.model_validate(raw)
        except Exception:
            return None

    def get_exact(
        self,
        video_id: str,
        lang: str,
        source_type: SourceType,
    ) -> TranscriptResponse | None:
        path = self._build_path(video_id, lang, source_type)
        if not path.is_file():
            return None
        resp = self._read_response(path)
        if resp is None:
            return None
        return resp.model_copy(update={"cached": True})

    def get_for_request(
        self,
        video_id: str,
        lang: str,
        prefer_manual: bool,
        track_selector: Callable[[list[TrackInfo], str, bool], TrackInfo | None],
    ) -> TranscriptResponse | None:
        """
        Resolve a cached transcript for `(video_id, lang, prefer_manual)`.
        Uses `available_tracks` recorded in any existing cache file for `video_id`
        together with `track_selector` so we:
          - Hit cache when the winning track (e.g. `en-US` manual or `en` auto-only) is already cached.
          - Miss cache when the user requests a different track that hasn't been fetched yet.
        """
        preferred_source: SourceType = "manual" if prefer_manual else "auto_generated"
        exact = self.get_exact(video_id, lang, preferred_source)
        if exact is not None:
            return exact

        existing_files = self._video_files(video_id)
        if not existing_files:
            return None

        loaded: list[TranscriptResponse] = []
        for path in existing_files:
            resp = self._read_response(path)
            if resp is not None:
                loaded.append(resp)

        if not loaded:
            return None

        # Use available_tracks from the most recent cached entry for this video
        latest = max(loaded, key=lambda item: item.extracted_at)
        selected = track_selector(latest.available_tracks, lang, prefer_manual)
        if selected is None:
            return None

        target_source: SourceType = "auto_generated" if selected.is_generated else "manual"
        for item in loaded:
            if item.language == selected.code and item.source_type == target_source:
                return item.model_copy(update={"cached": True})

        return None

    def save(self, response: TranscriptResponse) -> Path:
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        path = self._build_path(response.video_id, response.language, response.source_type)
        payload = response.model_copy(update={"cached": False}).model_dump(mode="json")
        tmp_path = path.with_suffix(".json.tmp")
        tmp_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp_path.replace(path)
        return path

    def list_history(self) -> list[HistoryItem]:
        """Return newest-first history items, deduplicated by video_id (latest extracted track kept)."""
        if not self.cache_dir.exists():
            return []

        latest_by_video: dict[str, HistoryItem] = {}
        for path in self.cache_dir.glob("*__*__*.json"):
            resp = self._read_response(path)
            if resp is None:
                continue
            item = HistoryItem(
                video_id=resp.video_id,
                title=resp.title,
                channel=resp.channel,
                thumbnail_url=resp.thumbnail_url,
                duration_seconds=resp.duration_seconds,
                language=resp.language,
                language_name=resp.language_name,
                source_type=resp.source_type,
                word_count=resp.stats.word_count,
                segment_count=resp.stats.segment_count,
                estimated_wpm=resp.stats.estimated_wpm,
                extracted_at=resp.extracted_at,
            )
            existing = latest_by_video.get(item.video_id)
            if existing is None or item.extracted_at > existing.extracted_at:
                latest_by_video[item.video_id] = item

        return sorted(latest_by_video.values(), key=lambda x: x.extracted_at, reverse=True)

    def delete_video(self, video_id: str) -> bool:
        """Delete all cached track files for `video_id`. Returns True if at least one file was removed."""
        files = self._video_files(video_id)
        if not files:
            return False
        deleted_any = False
        for path in files:
            try:
                path.unlink()
                deleted_any = True
            except FileNotFoundError:
                pass
        return deleted_any
