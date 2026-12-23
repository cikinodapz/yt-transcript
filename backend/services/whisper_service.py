from __future__ import annotations

import logging
import os
import site
import subprocess
import sys
import tempfile
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import numpy as np
import yt_dlp

from models.schemas import (
    TrackInfo,
    TranscriptResponse,
    TranscriptSegment,
    WhisperJobResponse,
    WhisperJobStatus,
    WhisperStatusResponse,
)
from services.cache import TranscriptCache
from services.formatter import (
    calculate_stats,
    clean_verbatim_text,
    compute_duration_from_segments,
    format_timestamp,
)
from services.metadata import VideoMetadata, default_thumbnail_url, fetch_video_metadata
from services.transcript import list_available_tracks_safe

logger = logging.getLogger(__name__)

# Silence harmless Windows symlink warning from HuggingFace Hub
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

# Default model tuned for RTX 3050 4GB VRAM: fast, English-specialized, ~1GB VRAM in int8_float16.
# Can be overridden via env var, e.g. WHISPER_MODEL=medium.en or WHISPER_MODEL=large-v3-turbo
DEFAULT_WHISPER_MODEL = os.getenv("WHISPER_MODEL", "small.en").strip() or "small.en"

ProgressCallback = Callable[[WhisperJobStatus, int, str], None]

_cuda_dll_handles: list[Any] = []
_cuda_dlls_registered = False
_gpu_name_checked = False
_cached_gpu_name: str | None = None
_model_lock = threading.Lock()
_loaded_models: dict[tuple[str, str, str], Any] = {}


class WhisperUnavailableError(Exception):
    """Raised when faster-whisper is not installed in the backend environment."""


class WhisperTranscriptionError(Exception):
    """Raised when downloading audio or running local Whisper transcription fails."""


@dataclass(frozen=True)
class AudioDownloadResult:
    audio_path: Path
    duration_seconds: int
    title: str
    channel: str


@dataclass(frozen=True)
class WhisperTranscriptionResult:
    language: str
    language_name: str
    segments: list[TranscriptSegment]
    duration_seconds: int
    title: str
    channel: str
    device: str
    model_name: str


def _register_cuda_dll_dirs() -> None:
    """
    On Windows, pip-installed nvidia-cublas-cu12 / nvidia-cudnn-cu12 place DLLs
    under `<site-packages>/nvidia/*/bin`. Register them so CTranslate2 can load CUDA
    without requiring a system-wide CUDA Toolkit installation.
    """
    global _cuda_dlls_registered
    if _cuda_dlls_registered:
        return
    _cuda_dlls_registered = True

    if os.name != "nt":
        return

    candidate_site_dirs: list[Path] = []
    for sp in site.getsitepackages():
        candidate_site_dirs.append(Path(sp))
    candidate_site_dirs.append(Path(sys.prefix) / "Lib" / "site-packages")

    seen: set[str] = set()
    current_path = os.environ.get("PATH", "")
    added_paths: list[str] = []

    for site_dir in candidate_site_dirs:
        nvidia_root = site_dir / "nvidia"
        if not nvidia_root.is_dir():
            continue
        for bin_dir in sorted(nvidia_root.glob("*/bin")):
            if not bin_dir.is_dir():
                continue
            resolved = str(bin_dir.resolve())
            if resolved in seen:
                continue
            seen.add(resolved)
            try:
                handle = os.add_dll_directory(resolved)
                _cuda_dll_handles.append(handle)
            except Exception:
                pass
            if resolved.lower() not in current_path.lower():
                added_paths.append(resolved)

    if added_paths:
        os.environ["PATH"] = os.pathsep.join(added_paths) + os.pathsep + current_path


def _detect_gpu_name() -> str | None:
    global _gpu_name_checked, _cached_gpu_name
    if _gpu_name_checked:
        return _cached_gpu_name
    _gpu_name_checked = True
    try:
        proc = subprocess.run(
            ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
        if proc.returncode == 0:
            first_line = next((line.strip() for line in proc.stdout.splitlines() if line.strip()), None)
            _cached_gpu_name = first_line
    except Exception:
        _cached_gpu_name = None
    return _cached_gpu_name


def get_whisper_status() -> WhisperStatusResponse:
    """Inspect local faster-whisper + NVIDIA CUDA availability."""
    _register_cuda_dll_dirs()
    model_name = os.getenv("WHISPER_MODEL", DEFAULT_WHISPER_MODEL).strip() or DEFAULT_WHISPER_MODEL

    try:
        import ctranslate2  # type: ignore[import-untyped]
        import faster_whisper  # noqa: F401  # type: ignore[import-untyped]
    except Exception:
        return WhisperStatusResponse(
            available=False,
            device="unavailable",
            compute_type="none",
            model_name=model_name,
            gpu_name=None,
        )

    cuda_count = 0
    try:
        cuda_count = int(ctranslate2.get_cuda_device_count())
    except Exception:
        cuda_count = 0

    if cuda_count > 0:
        return WhisperStatusResponse(
            available=True,
            device="cuda",
            compute_type="int8_float16",
            model_name=model_name,
            gpu_name=_detect_gpu_name() or "NVIDIA CUDA GPU",
        )

    return WhisperStatusResponse(
        available=True,
        device="cpu",
        compute_type="int8",
        model_name=model_name,
        gpu_name=None,
    )


def _select_model_name(requested_lang: str) -> str:
    configured = os.getenv("WHISPER_MODEL", DEFAULT_WHISPER_MODEL).strip() or DEFAULT_WHISPER_MODEL
    base_lang = requested_lang.strip().lower().split("-")[0]
    # `.en` models are English-only; strip `.en` only if user explicitly asks for another language
    if base_lang != "en" and configured.endswith(".en"):
        return configured[:-3]
    return configured


def _get_or_load_model(model_name: str, device: str, compute_type: str) -> Any:
    _register_cuda_dll_dirs()
    try:
        from faster_whisper import WhisperModel  # type: ignore[import-untyped]
    except Exception as exc:
        raise WhisperUnavailableError(
            "faster-whisper is not installed in the backend virtual environment."
        ) from exc

    key = (model_name, device, compute_type)
    with _model_lock:
        existing = _loaded_models.get(key)
        if existing is not None:
            return existing

        model = WhisperModel(model_name, device=device, compute_type=compute_type)
        _loaded_models[key] = model
        return model


def _download_audio_to_dir(
    video_id: str,
    target_dir: Path,
    on_progress: ProgressCallback | None = None,
) -> AudioDownloadResult:
    url = f"https://www.youtube.com/watch?v={video_id}"
    last_reported = -1

    def progress_hook(d: dict[str, Any]) -> None:
        nonlocal last_reported
        if on_progress is None:
            return
        if d.get("status") == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            downloaded = d.get("downloaded_bytes") or 0
            if total > 0:
                frac = min(1.0, max(0.0, float(downloaded) / float(total)))
                pct = 5 + int(frac * 20)  # 5% -> 25%
                if pct > last_reported:
                    last_reported = pct
                    on_progress("downloading_audio", pct, f"Downloading audio ({int(frac * 100)}%)…")
        elif d.get("status") == "finished":
            on_progress("downloading_audio", 25, "Audio downloaded. Preparing AI model…")

    base_opts: dict[str, Any] = {
        "format": "bestaudio/best",
        "outtmpl": str(target_dir / "%(id)s.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "retries": 2,
        "socket_timeout": 20,
        "js_runtimes": {"node": {}, "deno": {}},
        "remote_components": ["ejs:github"],
        "progress_hooks": [progress_hook],
    }

    # Try standard client first, then fallback player clients if YouTube JS signature fails
    attempts: list[dict[str, Any]] = [
        base_opts,
        {
            **base_opts,
            "extractor_args": {"youtube": {"player_client": ["android", "tv_embedded"]}},
        },
        {
            **base_opts,
            "extractor_args": {"youtube": {"player_client": ["ios", "web"]}},
        },
    ]

    last_error: Exception | None = None
    info: dict[str, Any] | None = None

    for opts in attempts:
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                extracted = ydl.extract_info(url, download=True)
                if isinstance(extracted, dict):
                    info = extracted
                    break
        except Exception as exc:
            last_error = exc
            continue

    downloaded_files = [
        p
        for p in sorted(target_dir.iterdir())
        if p.is_file() and not p.name.endswith(".part") and p.stat().st_size > 0
    ]

    if not downloaded_files:
        raise WhisperTranscriptionError(
            f"Failed to download audio for video '{video_id}': {last_error or 'no audio file created'}"
        )

    audio_path = downloaded_files[0]
    raw_duration = info.get("duration") if isinstance(info, dict) else 0
    duration_seconds = (
        int(round(float(raw_duration)))
        if isinstance(raw_duration, (int, float)) and raw_duration > 0
        else 0
    )
    title = str((info or {}).get("title") or "").strip()
    channel = str((info or {}).get("channel") or (info or {}).get("uploader") or "").strip()

    return AudioDownloadResult(
        audio_path=audio_path,
        duration_seconds=duration_seconds,
        title=title,
        channel=channel,
    )


def _decode_audio_16k(audio_path: Path) -> np.ndarray:
    """
    Decode any audio container (.webm, .m4a, .opus, .mp3, ...) into a 16kHz mono float32
    NumPy array for faster-whisper. Uses ffmpeg when available (immune to PyAV API changes),
    with a pure-PyAV fallback if ffmpeg is not on PATH.
    """
    try:
        proc = subprocess.run(
            [
                "ffmpeg",
                "-nostdin",
                "-hide_banner",
                "-loglevel",
                "error",
                "-threads",
                "0",
                "-i",
                str(audio_path),
                "-f",
                "f32le",
                "-ac",
                "1",
                "-acodec",
                "pcm_f32le",
                "-ar",
                "16000",
                "-",
            ],
            capture_output=True,
            check=True,
        )
        audio = np.frombuffer(proc.stdout, dtype=np.float32)
        if audio.size > 0:
            return audio
    except Exception as ffmpeg_exc:
        logger.debug("ffmpeg decode fallback to PyAV: %s", ffmpeg_exc)

    # Pure-PyAV fallback compatible with PyAV >= 19 (no deprecated metadata_errors kwarg)
    import av  # type: ignore[import-untyped]

    chunks: list[np.ndarray] = []
    resampler = av.audio.resampler.AudioResampler(format="fltp", layout="mono", rate=16000)
    with av.open(str(audio_path), mode="r") as container:
        for frame in container.decode(audio=0):
            for resampled in resampler.resample(frame):
                arr = resampled.to_ndarray()
                chunks.append(arr.reshape(-1).astype(np.float32, copy=False))
        for resampled in resampler.resample(None):
            arr = resampled.to_ndarray()
            chunks.append(arr.reshape(-1).astype(np.float32, copy=False))

    if not chunks:
        raise WhisperTranscriptionError(f"Could not decode any audio samples from '{audio_path.name}'.")
    return np.concatenate(chunks)


def _run_whisper_inference(
    audio_data: np.ndarray,
    model_name: str,
    device: str,
    compute_type: str,
    base_lang: str,
    total_duration: float,
    on_progress: ProgressCallback | None = None,
) -> tuple[list[TranscriptSegment], float]:
    model = _get_or_load_model(model_name, device, compute_type)

    if on_progress:
        hw_label = f"GPU ({device.upper()})" if device == "cuda" else "CPU"
        on_progress("transcribing", 35, f"Transcribing English audio on {hw_label} ({model_name})…")

    # Tuned for verbatim English speech + music/Nightcore:
    # - condition_on_previous_text=False avoids repetition loops during instrumental breaks
    # - vad_filter=False preserves singing vocals over loud background music
    segments_iter, info = model.transcribe(
        audio_data,
        language=base_lang,
        task="transcribe",
        beam_size=5,
        condition_on_previous_text=False,
        no_speech_threshold=0.6,
        compression_ratio_threshold=2.4,
        vad_filter=False,
    )

    effective_duration = float(getattr(info, "duration", 0.0) or 0.0)
    if effective_duration <= 0.0:
        effective_duration = total_duration

    segments: list[TranscriptSegment] = []
    last_pct = 35

    for raw_seg in segments_iter:
        cleaned = clean_verbatim_text(str(getattr(raw_seg, "text", "")))
        if not cleaned:
            continue

        start_val = max(0.0, float(getattr(raw_seg, "start", 0.0)))
        end_val = max(start_val, float(getattr(raw_seg, "end", start_val)))
        duration_val = max(0.0, end_val - start_val)

        segments.append(
            TranscriptSegment(
                start=round(start_val, 3),
                duration=round(duration_val, 3),
                timestamp=format_timestamp(start_val),
                text=cleaned,
            )
        )

        if on_progress and effective_duration > 0:
            frac = min(1.0, max(0.0, end_val / effective_duration))
            pct = 35 + int(frac * 63)  # 35% -> 98%
            if pct > last_pct:
                last_pct = pct
                on_progress(
                    "transcribing",
                    pct,
                    f"Transcribing English audio… {int(frac * 100)}% ({len(segments)} lines)",
                )

    return segments, effective_duration


def transcribe_video_with_whisper(
    video_id: str,
    lang: str = "en",
    on_progress: ProgressCallback | None = None,
) -> WhisperTranscriptionResult:
    """
    Download a YouTube video's audio into a temporary directory and transcribe it
    locally into English using faster-whisper (CUDA GPU with automatic CPU fallback).
    """
    status = get_whisper_status()
    if not status.available:
        raise WhisperUnavailableError(
            "Local Whisper AI is not installed. Run: pip install faster-whisper nvidia-cublas-cu12 nvidia-cudnn-cu12"
        )

    base_lang = lang.strip().lower().split("-")[0] or "en"
    model_name = _select_model_name(base_lang)

    if on_progress:
        on_progress("downloading_audio", 5, "Downloading audio stream from YouTube…")

    with tempfile.TemporaryDirectory(prefix=f"yt_whisper_{video_id}_") as tmp_dir:
        download = _download_audio_to_dir(video_id, Path(tmp_dir), on_progress=on_progress)
        audio_data = _decode_audio_16k(download.audio_path)

        device = status.device
        compute_type = status.compute_type

        if on_progress:
            hw_desc = status.gpu_name or ("CUDA GPU" if device == "cuda" else "CPU")
            on_progress(
                "loading_model",
                28,
                f"Loading Whisper '{model_name}' on {hw_desc} (first run downloads model once)…",
            )

        try:
            segments, inferred_duration = _run_whisper_inference(
                audio_data=audio_data,
                model_name=model_name,
                device=device,
                compute_type=compute_type,
                base_lang=base_lang,
                total_duration=float(download.duration_seconds),
                on_progress=on_progress,
            )
        except WhisperUnavailableError:
            raise
        except Exception as cuda_exc:
            if device != "cuda":
                raise WhisperTranscriptionError(f"Whisper transcription failed: {cuda_exc}") from cuda_exc

            logger.warning("CUDA Whisper failed (%s); falling back to CPU int8.", cuda_exc)
            device = "cpu"
            compute_type = "int8"
            if on_progress:
                on_progress("loading_model", 30, "GPU fallback triggered — switching to CPU mode…")
            try:
                segments, inferred_duration = _run_whisper_inference(
                    audio_data=audio_data,
                    model_name=model_name,
                    device=device,
                    compute_type=compute_type,
                    base_lang=base_lang,
                    total_duration=float(download.duration_seconds),
                    on_progress=on_progress,
                )
            except Exception as cpu_exc:
                raise WhisperTranscriptionError(
                    f"Whisper transcription failed on both GPU and CPU: {cpu_exc}"
                ) from cpu_exc

    if not segments:
        raise WhisperTranscriptionError(
            f"Whisper AI could not detect any spoken/sung English words in video '{video_id}'."
        )

    final_duration = (
        download.duration_seconds
        if download.duration_seconds > 0
        else int(round(inferred_duration))
        if inferred_duration > 0
        else compute_duration_from_segments(segments)
    )

    lang_label = "English (Whisper AI)" if base_lang == "en" else f"{base_lang.upper()} (Whisper AI)"

    return WhisperTranscriptionResult(
        language=base_lang,
        language_name=lang_label,
        segments=segments,
        duration_seconds=final_duration,
        title=download.title,
        channel=download.channel,
        device=device,
        model_name=model_name,
    )


class WhisperJobManager:
    """
    Manages background local Whisper transcription jobs (1 concurrent worker to fit
    safely within RTX 3050 4GB VRAM) with live polling status and cache persistence.
    """

    def __init__(self, cache: TranscriptCache) -> None:
        self._cache = cache
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="whisper-job")
        self._lock = threading.Lock()
        self._jobs: dict[str, WhisperJobResponse] = {}
        self._active_by_key: dict[tuple[str, str], str] = {}

    def get_job(self, job_id: str) -> WhisperJobResponse | None:
        with self._lock:
            return self._jobs.get(job_id)

    def start_job(
        self,
        video_id: str,
        lang: str = "en",
        force_refresh: bool = False,
    ) -> WhisperJobResponse:
        base_lang = lang.strip().lower().split("-")[0] or "en"
        status = get_whisper_status()
        if not status.available:
            raise WhisperUnavailableError(
                "Local Whisper AI is not installed in the backend environment."
            )

        # Return instant cached result if already transcribed with Whisper
        if not force_refresh:
            cached = self._cache.get_exact(video_id, base_lang, "whisper_ai")
            if cached is not None:
                job_id = uuid.uuid4().hex[:12]
                completed = WhisperJobResponse(
                    job_id=job_id,
                    video_id=video_id,
                    status="completed",
                    progress=100,
                    message="Loaded English Whisper AI transcript from local cache.",
                    device=status.device,
                    model_name=status.model_name,
                    result=cached,
                )
                with self._lock:
                    self._jobs[job_id] = completed
                return completed

        key = (video_id, base_lang)
        with self._lock:
            existing_id = self._active_by_key.get(key)
            if existing_id is not None:
                existing_job = self._jobs.get(existing_id)
                if existing_job is not None and existing_job.status not in ("completed", "failed"):
                    return existing_job

            job_id = uuid.uuid4().hex[:12]
            job = WhisperJobResponse(
                job_id=job_id,
                video_id=video_id,
                status="queued",
                progress=0,
                message="Queued for local Whisper AI transcription…",
                device=status.device,
                model_name=status.model_name,
            )
            self._jobs[job_id] = job
            self._active_by_key[key] = job_id

        self._executor.submit(self._run_job, job_id, video_id, base_lang, key)
        return job

    def _update_job(
        self,
        job_id: str,
        *,
        status: WhisperJobStatus,
        progress: int,
        message: str,
        device: str | None = None,
        model_name: str | None = None,
        result: TranscriptResponse | None = None,
        error: str | None = None,
    ) -> None:
        with self._lock:
            prev = self._jobs.get(job_id)
            if prev is None:
                return
            self._jobs[job_id] = prev.model_copy(
                update={
                    "status": status,
                    "progress": max(0, min(100, progress)),
                    "message": message,
                    "device": device if device is not None else prev.device,
                    "model_name": model_name if model_name is not None else prev.model_name,
                    "result": result if result is not None else prev.result,
                    "error": error,
                }
            )

    def _run_job(
        self,
        job_id: str,
        video_id: str,
        base_lang: str,
        key: tuple[str, str],
    ) -> None:
        try:
            def on_progress(stage: WhisperJobStatus, pct: int, msg: str) -> None:
                self._update_job(job_id, status=stage, progress=pct, message=msg)

            whisper_res = transcribe_video_with_whisper(
                video_id=video_id,
                lang=base_lang,
                on_progress=on_progress,
            )

            # Collect existing YouTube tracks (best-effort; empty if captions disabled)
            yt_tracks = list_available_tracks_safe(video_id)
            whisper_track = TrackInfo(
                code=whisper_res.language,
                name=whisper_res.language_name,
                is_generated=True,
                source_type="whisper_ai",
            )
            available_tracks = [whisper_track] + [
                t
                for t in yt_tracks
                if not (t.code == whisper_track.code and t.resolved_source_type() == "whisper_ai")
            ]

            # Build metadata (prefer download title/channel, fallback to metadata service)
            if whisper_res.title and whisper_res.channel:
                metadata = VideoMetadata(
                    title=whisper_res.title,
                    channel=whisper_res.channel,
                    thumbnail_url=default_thumbnail_url(video_id),
                    duration_seconds=whisper_res.duration_seconds,
                )
            else:
                fetched_meta = fetch_video_metadata(video_id)
                metadata = VideoMetadata(
                    title=whisper_res.title or fetched_meta.title,
                    channel=whisper_res.channel or fetched_meta.channel,
                    thumbnail_url=fetched_meta.thumbnail_url,
                    duration_seconds=whisper_res.duration_seconds or fetched_meta.duration_seconds,
                )

            duration_seconds = (
                metadata.duration_seconds
                if metadata.duration_seconds > 0
                else compute_duration_from_segments(whisper_res.segments)
            )
            stats = calculate_stats(whisper_res.segments, duration_seconds)
            extracted_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

            response = TranscriptResponse(
                video_id=video_id,
                title=metadata.title,
                channel=metadata.channel,
                thumbnail_url=metadata.thumbnail_url,
                duration_seconds=duration_seconds,
                language=whisper_res.language,
                language_name=whisper_res.language_name,
                source_type="whisper_ai",
                cached=False,
                extracted_at=extracted_at,
                available_tracks=available_tracks,
                stats=stats,
                segments=whisper_res.segments,
            )

            self._cache.save(response)

            self._update_job(
                job_id,
                status="completed",
                progress=100,
                message=f"Transcribed {stats.word_count:,} words on {whisper_res.device.upper()} ({whisper_res.model_name}).",
                device=whisper_res.device,
                model_name=whisper_res.model_name,
                result=response,
            )
        except Exception as exc:
            logger.exception("Whisper job %s failed for video %s", job_id, video_id)
            self._update_job(
                job_id,
                status="failed",
                progress=0,
                message="Whisper AI transcription failed.",
                error=str(exc),
            )
        finally:
            with self._lock:
                if self._active_by_key.get(key) == job_id:
                    self._active_by_key.pop(key, None)
