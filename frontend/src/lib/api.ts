import type {
  DeleteHistoryResponse,
  HealthResponse,
  HistoryResponse,
  TranscriptRequest,
  TranscriptResponse,
  WhisperJobResponse,
  WhisperStatusResponse,
  WhisperTranscribeRequest,
} from "@/types/transcript";

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function parseErrorDetail(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { detail?: unknown };
    if (typeof data?.detail === "string" && data.detail.trim()) {
      return data.detail;
    }
  } catch {
    // Non-JSON response
  }
  return `Request failed with status ${res.status}`;
}

export async function checkHealth(): Promise<HealthResponse> {
  const res = await fetch("/api/health", {
    method: "GET",
    cache: "no-store",
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }
  return (await res.json()) as HealthResponse;
}

export async function fetchTranscript(
  payload: TranscriptRequest,
  signal?: AbortSignal
): Promise<TranscriptResponse> {
  let res: Response;
  try {
    res = await fetch("/api/transcript", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiError(
      0,
      "Unable to reach the transcript API. Make sure the FastAPI backend is running on port 8000."
    );
  }

  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }
  return (await res.json()) as TranscriptResponse;
}

export async function fetchHistory(): Promise<HistoryResponse> {
  const res = await fetch("/api/history", {
    method: "GET",
    cache: "no-store",
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }
  return (await res.json()) as HistoryResponse;
}

export async function deleteHistoryItem(
  videoId: string
): Promise<DeleteHistoryResponse> {
  const res = await fetch(`/api/history/${encodeURIComponent(videoId)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }
  return (await res.json()) as DeleteHistoryResponse;
}

export async function fetchWhisperStatus(): Promise<WhisperStatusResponse> {
  const res = await fetch("/api/whisper/status", {
    method: "GET",
    cache: "no-store",
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }
  return (await res.json()) as WhisperStatusResponse;
}

export async function startWhisperTranscription(
  payload: WhisperTranscribeRequest,
  signal?: AbortSignal
): Promise<WhisperJobResponse> {
  let res: Response;
  try {
    res = await fetch("/api/whisper/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiError(
      0,
      "Unable to reach the local Whisper AI API. Make sure the FastAPI backend is running on port 8000."
    );
  }
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }
  return (await res.json()) as WhisperJobResponse;
}

export async function pollWhisperJob(
  jobId: string,
  signal?: AbortSignal
): Promise<WhisperJobResponse> {
  const res = await fetch(`/api/whisper/jobs/${encodeURIComponent(jobId)}`, {
    method: "GET",
    cache: "no-store",
    signal,
  });
  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorDetail(res));
  }
  return (await res.json()) as WhisperJobResponse;
}
