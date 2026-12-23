from __future__ import annotations

import asyncio
import sys
from datetime import datetime, timezone
from pathlib import Path

# Ensure sibling packages (`models`, `services`) resolve whether launched from `backend/` or repo root
_BACKEND_DIR = Path(__file__).resolve().parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from models.schemas import (
    DeleteHistoryResponse,
    HealthResponse,
    HistoryResponse,
    TranscriptRequest,
    TranscriptResponse,
)
from services.cache import TranscriptCache
from services.formatter import calculate_stats, compute_duration_from_segments
from services.metadata import VideoMetadata, default_thumbnail_url, fetch_video_metadata
from services.transcript import (
    TranscriptUnavailableError,
    UpstreamYouTubeError,
    fetch_transcript,
    select_track,
)
from services.youtube_parser import (
    InvalidYouTubeURLError,
    extract_video_id,
    is_valid_video_id,
)


def create_app(cache: TranscriptCache | None = None) -> FastAPI:
    app = FastAPI(
        title="YouTube Transcript Extractor API",
        description="Strict Verbatim YouTube Transcript Extractor for English Shadowing",
        version="1.0.0",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:3000",
            "http://127.0.0.1:3000",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    transcript_cache = cache or TranscriptCache()
    app.state.cache = transcript_cache

    @app.get("/api/health", response_model=HealthResponse)
    async def health() -> HealthResponse:
        return HealthResponse(status="ok")

    @app.post("/api/transcript", response_model=TranscriptResponse)
    async def get_transcript(payload: TranscriptRequest) -> TranscriptResponse:
        try:
            video_id = extract_video_id(payload.url)
        except InvalidYouTubeURLError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        active_cache: TranscriptCache = app.state.cache

        if not payload.force_refresh:
            cached_response = active_cache.get_for_request(
                video_id=video_id,
                lang=payload.lang,
                prefer_manual=payload.prefer_manual,
                track_selector=select_track,
            )
            if cached_response is not None:
                return cached_response

        transcript_task = asyncio.to_thread(
            fetch_transcript,
            video_id,
            payload.lang,
            payload.prefer_manual,
        )
        metadata_task = asyncio.to_thread(fetch_video_metadata, video_id)

        transcript_res, metadata_res = await asyncio.gather(
            transcript_task,
            metadata_task,
            return_exceptions=True,
        )

        if isinstance(transcript_res, BaseException):
            if isinstance(transcript_res, InvalidYouTubeURLError):
                raise HTTPException(status_code=400, detail=str(transcript_res)) from transcript_res
            if isinstance(transcript_res, TranscriptUnavailableError):
                raise HTTPException(status_code=404, detail=str(transcript_res)) from transcript_res
            if isinstance(transcript_res, UpstreamYouTubeError):
                raise HTTPException(status_code=502, detail=str(transcript_res)) from transcript_res
            raise HTTPException(
                status_code=502,
                detail=f"Upstream YouTube fetch failed: {transcript_res}",
            ) from transcript_res

        if isinstance(metadata_res, BaseException) or not isinstance(metadata_res, VideoMetadata):
            metadata = VideoMetadata(
                title=f"YouTube Video ({video_id})",
                channel="Unknown Channel",
                thumbnail_url=default_thumbnail_url(video_id),
                duration_seconds=0,
            )
        else:
            metadata = metadata_res

        duration_seconds = (
            metadata.duration_seconds
            if metadata.duration_seconds > 0
            else compute_duration_from_segments(transcript_res.segments)
        )
        stats = calculate_stats(transcript_res.segments, duration_seconds)
        extracted_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

        response = TranscriptResponse(
            video_id=video_id,
            title=metadata.title,
            channel=metadata.channel,
            thumbnail_url=metadata.thumbnail_url,
            duration_seconds=duration_seconds,
            language=transcript_res.language,
            language_name=transcript_res.language_name,
            source_type=transcript_res.source_type,
            cached=False,
            extracted_at=extracted_at,
            available_tracks=transcript_res.available_tracks,
            stats=stats,
            segments=transcript_res.segments,
        )

        active_cache.save(response)
        return response

    @app.get("/api/history", response_model=HistoryResponse)
    async def list_history() -> HistoryResponse:
        active_cache: TranscriptCache = app.state.cache
        return HistoryResponse(items=active_cache.list_history())

    @app.delete("/api/history/{video_id}", response_model=DeleteHistoryResponse)
    async def delete_history(video_id: str) -> DeleteHistoryResponse:
        if not is_valid_video_id(video_id):
            raise HTTPException(
                status_code=404,
                detail=f"No cached transcript found for video '{video_id}'.",
            )
        active_cache: TranscriptCache = app.state.cache
        deleted = active_cache.delete_video(video_id)
        if not deleted:
            raise HTTPException(
                status_code=404,
                detail=f"No cached transcript found for video '{video_id}'.",
            )
        return DeleteHistoryResponse(deleted=True, video_id=video_id)

    return app


app = create_app()
