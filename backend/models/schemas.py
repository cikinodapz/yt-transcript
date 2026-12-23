from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


SourceType = Literal["manual", "auto_generated"]


class TranscriptRequest(BaseModel):
    url: str = Field(..., description="YouTube URL or 11-character video ID")
    lang: str = Field(default="en", min_length=1, description="Preferred language code (e.g. 'en')")
    prefer_manual: bool = Field(default=True, description="Prefer manual captions over auto-generated")
    force_refresh: bool = Field(default=False, description="Bypass local cache and re-fetch from YouTube")


class TrackInfo(BaseModel):
    code: str
    name: str
    is_generated: bool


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
