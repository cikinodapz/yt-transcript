from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


SourceType = Literal["manual", "auto_generated", "whisper_ai"]

WhisperJobStatus = Literal[
    "queued",
    "downloading_audio",
    "loading_model",
    "transcribing",
    "completed",
    "failed",
]


class TranscriptRequest(BaseModel):
    url: str = Field(..., description="YouTube URL or 11-character video ID")
    lang: str = Field(default="en", min_length=1, description="Preferred language code (e.g. 'en')")
    prefer_manual: bool = Field(default=True, description="Prefer manual captions over auto-generated")
    prefer_source: SourceType | None = Field(
        default=None,
        description="Optional explicit track source preference ('manual', 'auto_generated', or 'whisper_ai')",
    )
    force_refresh: bool = Field(default=False, description="Bypass local cache and re-fetch from YouTube")


class WhisperTranscribeRequest(BaseModel):
    url: str = Field(..., description="YouTube URL or 11-character video ID")
    lang: str = Field(default="en", min_length=1, description="Target language code (defaults to 'en')")
    force_refresh: bool = Field(default=False, description="Force re-transcribing audio even if cached")


class TrackInfo(BaseModel):
    code: str
    name: str
    is_generated: bool
    source_type: SourceType | None = None

    def resolved_source_type(self) -> SourceType:
        if self.source_type is not None:
            return self.source_type
        return "auto_generated" if self.is_generated else "manual"


class TranscriptStats(BaseModel):
    segment_count: int
    word_count: int
    estimated_wpm: int


class TranscriptSegment(BaseModel):
    start: float
    duration: float
    timestamp: str
    text: str


class TranscriptResponse(BaseModel):
    video_id: str
    title: str
    channel: str
    thumbnail_url: str
    duration_seconds: int
    language: str
    language_name: str
    source_type: SourceType
    cached: bool
    extracted_at: str
    available_tracks: list[TrackInfo]
    stats: TranscriptStats
    segments: list[TranscriptSegment]


class WhisperStatusResponse(BaseModel):
    available: bool
    device: str
    compute_type: str
    model_name: str
    gpu_name: str | None = None


class WhisperJobResponse(BaseModel):
    job_id: str
    video_id: str
    status: WhisperJobStatus
    progress: int = Field(ge=0, le=100)
    message: str
    device: str | None = None
    model_name: str | None = None
    result: TranscriptResponse | None = None
    error: str | None = None


class HistoryItem(BaseModel):
    video_id: str
    title: str
    channel: str
    thumbnail_url: str
    duration_seconds: int
    language: str
    language_name: str
    source_type: SourceType
    word_count: int
    segment_count: int
    estimated_wpm: int
    extracted_at: str


class HistoryResponse(BaseModel):
    items: list[HistoryItem]


class DeleteHistoryResponse(BaseModel):
    deleted: bool
    video_id: str


class HealthResponse(BaseModel):
    status: str
