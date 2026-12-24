interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  TRANSCRIPT_CACHE: KVNamespace;
  BACKEND_ORIGIN?: string;
  BACKEND_TOKEN?: string;
}

interface KVNamespace {
  get(key: string, type?: "text" | "json"): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string }): Promise<{ keys: Array<{ name: string }> }>;
}

type SourceType = "manual" | "auto_generated" | "whisper_ai";

interface TrackInfo {
  code: string;
  name: string;
  is_generated: boolean;
  source_type: SourceType;
}

interface TranscriptSegment {
  start: number;
  duration: number;
  timestamp: string;
  text: string;
}

interface TranscriptStats {
  segment_count: number;
  word_count: number;
  estimated_wpm: number;
}

interface TranscriptResponse {
  video_id: string;
  title: string;
  channel: string;
  thumbnail_url: string;
  duration_seconds: number;
  language: string;
  language_name: string;
  source_type: SourceType;
  cached: boolean;
  extracted_at: string;
  available_tracks: TrackInfo[];
  stats: TranscriptStats;
  segments: TranscriptSegment[];
}

interface HistoryItem {
  video_id: string;
  title: string;
  channel: string;
  thumbnail_url: string;
  duration_seconds: number;
  language: string;
  language_name: string;
  source_type: SourceType;
  word_count: number;
  segment_count: number;
  estimated_wpm: number;
  extracted_at: string;
}

interface RawCaptionTrack {
  baseUrl: string;
  languageCode: string;
  name?: { simpleText?: string; runs?: Array<{ text?: string }> };
  kind?: string;
}

interface PlayerResponseData {
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: RawCaptionTrack[];
    };
  };
  videoDetails?: {
    title?: string;
    author?: string;
    lengthSeconds?: string;
  };
  playabilityStatus?: {
    status?: string;
    reason?: string;
  };
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const ALLOWED_YT_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
  "www.youtu.be",
]);

const HISTORY_INDEX_KEY = "history:index";
const CACHE_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days
const SAFE_PROXY_HEADERS = [
  "accept",
  "accept-language",
  "content-type",
  "origin",
  "user-agent",
];

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...(extraHeaders || {}),
    },
  });
}

function resolveBackendOrigin(env: Env): string | null {
  const raw = (env.BACKEND_ORIGIN || "").trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

function buildProxyHeaders(request: Request, env: Env): Headers {
  const headers = new Headers();
  for (const name of SAFE_PROXY_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const token = (env.BACKEND_TOKEN || "").trim();
  if (token) {
    headers.set("X-Backend-Token", token);
  }
  headers.set("X-Forwarded-By", "yt-transcript-worker");
  return headers;
}

function withBackendModeHeader(response: Response, mode: string): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Backend-Mode", mode);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function proxyToBackend(
  request: Request,
  backendOrigin: string,
  env: Env,
  options: { timeoutMs: number; bodyText?: string }
): Promise<{ response: Response | null; offline: boolean }> {
  const incomingUrl = new URL(request.url);
  const targetUrl = `${backendOrigin}${incomingUrl.pathname}${incomingUrl.search}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);

  try {
    const method = request.method.toUpperCase();
    const hasBody = method !== "GET" && method !== "HEAD";
    const resp = await fetch(targetUrl, {
      method,
      headers: buildProxyHeaders(request, env),
      body: hasBody
        ? options.bodyText !== undefined
          ? options.bodyText
          : request.body
        : undefined,
      redirect: "manual",
      signal: controller.signal,
    });

    const contentType = (resp.headers.get("content-type") || "").toLowerCase();
    const isJson = contentType.includes("application/json");
    if (
      resp.status === 530 ||
      ((resp.status === 502 || resp.status === 503 || resp.status === 504) && !isJson)
    ) {
      return { response: null, offline: true };
    }

    return { response: resp, offline: false };
  } catch {
    return { response: null, offline: true };
  } finally {
    clearTimeout(timer);
  }
}

function scheduleBackground(ctx: ExecutionContext | undefined, promise: Promise<unknown>): void {
  const safePromise = promise.catch(() => undefined);
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(safePromise);
  }
}

function isValidVideoId(value: string): boolean {
  return VIDEO_ID_RE.test(value);
}

function extractVideoId(rawInput: string): string {
  const cleaned = (rawInput || "").trim();
  if (!cleaned) {
    throw new HttpError(400, "YouTube URL or video ID cannot be empty.");
  }
  if (isValidVideoId(cleaned)) {
    return cleaned;
  }

  let candidate = cleaned;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    if (/^(www\.|m\.|music\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be)\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      throw new HttpError(400, "Invalid YouTube URL or 11-character video ID.");
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new HttpError(400, "Invalid YouTube URL.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new HttpError(400, "Invalid YouTube URL protocol.");
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YT_HOSTS.has(host)) {
    throw new HttpError(400, "URL must be a valid YouTube link.");
  }

  const segments = parsed.pathname.split("/").filter(Boolean);

  if (host === "youtu.be" || host === "www.youtu.be") {
    const id = segments[0] || "";
    if (isValidVideoId(id)) return id;
    throw new HttpError(400, "Could not extract a valid 11-character YouTube video ID.");
  }

  const vParam = parsed.searchParams.get("v") || "";
  if (isValidVideoId(vParam)) return vParam;

  if (segments.length >= 2 && ["shorts", "live", "embed", "v"].includes(segments[0])) {
    const id = segments[1] || "";
    if (isValidVideoId(id)) return id;
  }

  throw new HttpError(400, "Could not extract a valid 11-character YouTube video ID.");
}

function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&apos;": "'",
    "&nbsp;": " ",
  };
  // Decode twice in case YouTube double-encodes entities like &amp;#39;
  let text = input;
  for (let pass = 0; pass < 2; pass++) {
    text = text
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : _;
      })
      .replace(/&#(\d+);/g, (_, dec: string) => {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : _;
      })
      .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (m) => named[m] ?? m);
  }
  return text;
}

function cleanVerbatimText(raw: string): string {
  // Strip any inner XML/HTML cue tags (e.g. <font>, <i>) while keeping bracketed cues like [Music]
  const withoutTags = raw.replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, " ").trim();
}

function formatTimestamp(startSeconds: number): string {
  const s = Math.max(0, Math.floor(startSeconds));
  if (s < 3600) {
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function computeDurationFromSegments(segments: TranscriptSegment[]): number {
  let maxEnd = 0;
  for (const seg of segments) {
    const end = Math.max(0, seg.start) + Math.max(0, seg.duration);
    if (end > maxEnd) maxEnd = end;
  }
  return Math.round(maxEnd);
}

function calculateStats(segments: TranscriptSegment[], durationSeconds: number): TranscriptStats {
  const segment_count = segments.length;
  let word_count = 0;
  for (const seg of segments) {
    const trimmed = seg.text.trim();
    if (trimmed) word_count += trimmed.split(/\s+/).length;
  }
  const effectiveDuration =
    durationSeconds > 0 ? durationSeconds : computeDurationFromSegments(segments);
  const estimated_wpm =
    word_count > 0 && effectiveDuration > 0
      ? Math.round((word_count * 60) / effectiveDuration)
      : 0;
  return { segment_count, word_count, estimated_wpm };
}

function normalizeLang(code: string): string {
  return code.trim().toLowerCase().replace(/_/g, "-");
}

function matchTrackByLang(pool: TrackInfo[], targetLang: string): TrackInfo | null {
  if (pool.length === 0) return null;
  const req = normalizeLang(targetLang);
  const reqBase = req.split("-")[0];

  for (const t of pool) {
    if (normalizeLang(t.code) === req) return t;
  }
  const prefix = `${req}-`;
  for (const t of pool) {
    if (normalizeLang(t.code).startsWith(prefix)) return t;
  }
  for (const t of pool) {
    if (normalizeLang(t.code).split("-")[0] === reqBase) return t;
  }
  return null;
}

function selectTrack(
  availableTracks: TrackInfo[],
  lang = "en",
  preferManual = true,
  preferSource?: SourceType | null
): TrackInfo | null {
  if (availableTracks.length === 0) return null;

  const manual = availableTracks.filter((t) => t.source_type === "manual");
  const auto = availableTracks.filter((t) => t.source_type === "auto_generated");
  const whisper = availableTracks.filter((t) => t.source_type === "whisper_ai");

  if (preferSource === "whisper_ai") {
    const w = matchTrackByLang(whisper, lang);
    if (w) return w;
  }

  const selected = preferManual
    ? matchTrackByLang(manual, lang) ||
      matchTrackByLang(auto, lang) ||
      matchTrackByLang(whisper, lang)
    : matchTrackByLang(auto, lang) ||
      matchTrackByLang(manual, lang) ||
      matchTrackByLang(whisper, lang);

  if (selected) return selected;
  return manual[0] || auto[0] || whisper[0] || null;
}

function extractTrackName(raw: RawCaptionTrack): string {
  if (raw.name?.simpleText) return raw.name.simpleText;
  if (Array.isArray(raw.name?.runs)) {
    const joined = raw.name.runs.map((r) => r.text || "").join("").trim();
    if (joined) return joined;
  }
  return raw.languageCode;
}

interface InnerTubeClientSpec {
  clientName: string;
  clientVersion: string;
  userAgent: string;
  extra?: Record<string, unknown>;
}

const INNERTUBE_CLIENTS: InnerTubeClientSpec[] = [
  {
    clientName: "ANDROID",
    clientVersion: "20.10.38",
    userAgent: "com.google.android.youtube/20.10.38 (Linux; U; Android 14)",
    extra: { androidSdkVersion: 34 },
  },
  {
    clientName: "IOS",
    clientVersion: "20.10.4",
    userAgent: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)",
    extra: { deviceModel: "iPhone16,2" },
  },
  {
    clientName: "ANDROID_VR",
    clientVersion: "1.60.19",
    userAgent: "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
    extra: { deviceMake: "Oculus", deviceModel: "Quest 3", androidSdkVersion: 32 },
  },
  {
    clientName: "WEB_EMBEDDED_PLAYER",
    clientVersion: "1.20250101.01.00",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  },
];

async function fetchInnerTubePlayer(
  videoId: string,
  spec: InnerTubeClientSpec,
  apiKey?: string
): Promise<{ data: PlayerResponseData | null; status: number }> {
  const endpoint = apiKey
    ? `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}&prettyPrint=false`
    : "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
  const body = {
    context: {
      client: {
        clientName: spec.clientName,
        clientVersion: spec.clientVersion,
        hl: "en",
        gl: "US",
        ...(spec.extra || {}),
      },
    },
    videoId,
  };
  try {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent": spec.userAgent,
        Origin: "https://www.youtube.com",
      },
      body: JSON.stringify(body),
    });
    if (!resp.ok) return { data: null, status: resp.status };
    const data = (await resp.json()) as PlayerResponseData;
    return { data, status: resp.status };
  } catch {
    return { data: null, status: 0 };
  }
}

function extractJsonObjectAfter(source: string, marker: string): unknown | null {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf("{", idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

async function fetchYouTubePlayerData(videoId: string): Promise<PlayerResponseData> {
  // 1. Direct InnerTube player API
  for (const spec of INNERTUBE_CLIENTS) {
    const { data } = await fetchInnerTubePlayer(videoId, spec);
    const trackCount =
      data?.captions?.playerCaptionsTracklistRenderer?.captionTracks?.length || 0;
    if (trackCount > 0 && data) {
      return data;
    }
  }

  // 2. Fallback: Watch page HTML scrape + INNERTUBE_API_KEY
  let apiKey = "";
  let htmlPlayerData: PlayerResponseData | null = null;
  try {
    const watchResp = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=en`, {
      headers: {
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Cookie: "CONSENT=YES+cb.20210328-17-p0.en+FX+667",
      },
    });
    if (watchResp.ok) {
      const html = await watchResp.text();
      const keyMatch = html.match(/"INNERTUBE_API_KEY":\s*"([a-zA-Z0-9_-]+)"/);
      if (keyMatch) apiKey = keyMatch[1];
      const extracted = extractJsonObjectAfter(html, "ytInitialPlayerResponse =");
      if (extracted && typeof extracted === "object") {
        htmlPlayerData = extracted as PlayerResponseData;
      }
    }
  } catch {
    // Ignore and fall through to clean error
  }

  if (apiKey) {
    for (const spec of INNERTUBE_CLIENTS.slice(0, 2)) {
      const { data } = await fetchInnerTubePlayer(videoId, spec, apiKey);
      if (data?.captions?.playerCaptionsTracklistRenderer?.captionTracks?.length) {
        return data;
      }
    }
  }

  if (htmlPlayerData?.captions?.playerCaptionsTracklistRenderer?.captionTracks?.length) {
    return htmlPlayerData;
  }

  throw new HttpError(
    502,
    "YouTube blocked transcript requests from Cloudflare's datacenter IP ('Sign in to confirm you're not a bot'). Connect a self-hosted/tunneled backend or run locally via start.ps1 for full YouTube + GPU Whisper AI support."
  );
}

function parseCaptionPayload(rawText: string): TranscriptSegment[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  // Format 1: JSON3 (fmt=json3)
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        events?: Array<{
          tStartMs?: number;
          dDurationMs?: number;
          segs?: Array<{ utf8?: string }>;
        }>;
      };
      const segments: TranscriptSegment[] = [];
      for (const ev of parsed.events || []) {
        if (!ev.segs || typeof ev.tStartMs !== "number") continue;
        const joined = ev.segs.map((s) => s.utf8 || "").join("");
        const cleaned = cleanVerbatimText(joined);
        if (!cleaned) continue;
        const start = Math.max(0, ev.tStartMs / 1000);
        const duration = Math.max(0, (ev.dDurationMs || 0) / 1000);
        segments.push({
          start: Math.round(start * 1000) / 1000,
          duration: Math.round(duration * 1000) / 1000,
          timestamp: formatTimestamp(start),
          text: cleaned,
        });
      }
      if (segments.length > 0) return segments;
    } catch {
      // Fall through to XML parsers
    }
  }

  const segments: TranscriptSegment[] = [];

  // Format 2: Classic XML <text start="1.23" dur="4.56">...</text>
  const textTagRe = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;
  while ((match = textTagRe.exec(trimmed)) !== null) {
    const attrs = match[1] || "";
    const body = match[2] || "";
    const startMatch = attrs.match(/\bstart="([^"]+)"/);
    const durMatch = attrs.match(/\bdur="([^"]+)"/);
    const cleaned = cleanVerbatimText(body);
    if (!cleaned) continue;
    const start = Math.max(0, parseFloat(startMatch?.[1] || "0") || 0);
    const duration = Math.max(0, parseFloat(durMatch?.[1] || "0") || 0);
    segments.push({
      start: Math.round(start * 1000) / 1000,
      duration: Math.round(duration * 1000) / 1000,
      timestamp: formatTimestamp(start),
      text: cleaned,
    });
  }
  if (segments.length > 0) return segments;

  // Format 3: SRV3 XML <p t="1230" d="4560">...</p>
  const pTagRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  while ((match = pTagRe.exec(trimmed)) !== null) {
    const attrs = match[1] || "";
    const body = match[2] || "";
    const tMatch = attrs.match(/\bt="([^"]+)"/);
    const dMatch = attrs.match(/\bd="([^"]+)"/);
    if (!tMatch) continue;
    const cleaned = cleanVerbatimText(body);
    if (!cleaned) continue;
    const start = Math.max(0, (parseFloat(tMatch[1]) || 0) / 1000);
    const duration = Math.max(0, (parseFloat(dMatch?.[1] || "0") || 0) / 1000);
    segments.push({
      start: Math.round(start * 1000) / 1000,
      duration: Math.round(duration * 1000) / 1000,
      timestamp: formatTimestamp(start),
      text: cleaned,
    });
  }

  return segments;
}

async function fetchOEmbedMetadata(
  videoId: string
): Promise<{ title: string; channel: string } | null> {
  try {
    const url = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`;
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const data = (await resp.json()) as { title?: string; author_name?: string };
    return {
      title: (data.title || "").trim(),
      channel: (data.author_name || "").trim(),
    };
  } catch {
    return null;
  }
}

async function fetchLiveTranscript(
  videoId: string,
  lang: string,
  preferManual: boolean,
  preferSource?: SourceType | null
): Promise<TranscriptResponse> {
  const playerData = await fetchYouTubePlayerData(videoId);

  const playability = playerData.playabilityStatus?.status;
  if (playability === "ERROR" || playability === "UNPLAYABLE" || playability === "LOGIN_REQUIRED") {
    const reason = playerData.playabilityStatus?.reason || "Video is unavailable or restricted.";
    throw new HttpError(404, reason);
  }

  const rawTracks = playerData.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  if (rawTracks.length === 0) {
    throw new HttpError(
      404,
      `Subtitles are disabled or unavailable for video '${videoId}'.`
    );
  }

  // Order manual tracks first, then auto-generated
  const orderedRaw = [...rawTracks].sort((a, b) => {
    const aGen = a.kind === "asr" ? 1 : 0;
    const bGen = b.kind === "asr" ? 1 : 0;
    return aGen - bGen;
  });

  const availableTracks: TrackInfo[] = orderedRaw.map((t) => {
    const isGenerated = t.kind === "asr";
    return {
      code: String(t.languageCode),
      name: extractTrackName(t),
      is_generated: isGenerated,
      source_type: isGenerated ? "auto_generated" : "manual",
    };
  });

  const selectedInfo = selectTrack(availableTracks, lang, preferManual, preferSource);
  if (!selectedInfo) {
    throw new HttpError(404, `No subtitle tracks are available for video '${videoId}'.`);
  }

  const selectedRaw =
    orderedRaw.find(
      (t) =>
        String(t.languageCode) === selectedInfo.code &&
        (t.kind === "asr") === selectedInfo.is_generated
    ) || orderedRaw[0];

  const captionUrl = selectedRaw.baseUrl.replace(/&fmt=[^&]+/g, "");
  let segments: TranscriptSegment[] = [];

  // Try XML first (most lightweight), then JSON3 fallback
  for (const candidateUrl of [captionUrl, `${captionUrl}&fmt=json3`]) {
    const capResp = await fetch(candidateUrl, {
      headers: {
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      },
    });
    if (capResp.ok) {
      const text = await capResp.text();
      segments = parseCaptionPayload(text);
      if (segments.length > 0) break;
    }
  }

  if (segments.length === 0) {
    throw new HttpError(
      404,
      `Transcript track for video '${videoId}' contained no spoken segments.`
    );
  }

  let title = (playerData.videoDetails?.title || "").trim();
  let channel = (playerData.videoDetails?.author || "").trim();
  const rawLen = Number(playerData.videoDetails?.lengthSeconds || 0);
  const metaDuration = Number.isFinite(rawLen) && rawLen > 0 ? Math.round(rawLen) : 0;

  if (!title || !channel) {
    const oembed = await fetchOEmbedMetadata(videoId);
    if (oembed) {
      if (!title) title = oembed.title;
      if (!channel) channel = oembed.channel;
    }
  }

  const durationSeconds =
    metaDuration > 0 ? metaDuration : computeDurationFromSegments(segments);
  const stats = calculateStats(segments, durationSeconds);

  return {
    video_id: videoId,
    title: title || `YouTube Video (${videoId})`,
    channel: channel || "Unknown Channel",
    thumbnail_url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    duration_seconds: durationSeconds,
    language: selectedInfo.code,
    language_name: selectedInfo.name,
    source_type: selectedInfo.source_type,
    cached: false,
    extracted_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    available_tracks: availableTracks,
    stats,
    segments,
  };
}

function buildCacheKey(videoId: string, lang: string, sourceType: SourceType): string {
  const safeLang = lang.trim().replace(/[^A-Za-z0-9_-]+/g, "_") || "unknown";
  return `tx:${videoId}__${safeLang}__${sourceType}`;
}

async function getCachedTranscript(
  kv: KVNamespace,
  videoId: string,
  lang: string,
  preferManual: boolean,
  preferSource?: SourceType | null
): Promise<TranscriptResponse | null> {
  const directSource: SourceType =
    preferSource || (preferManual ? "manual" : "auto_generated");

  const direct = (await kv.get(
    buildCacheKey(videoId, lang, directSource),
    "json"
  )) as TranscriptResponse | null;
  if (direct) {
    return { ...direct, cached: true };
  }

  const listed = await kv.list({ prefix: `tx:${videoId}__` });
  if (!listed.keys.length) return null;

  const loaded: TranscriptResponse[] = [];
  for (const key of listed.keys) {
    const item = (await kv.get(key.name, "json")) as TranscriptResponse | null;
    if (item) loaded.push(item);
  }
  if (!loaded.length) return null;

  const latest = loaded.reduce((a, b) => (a.extracted_at >= b.extracted_at ? a : b));
  const selected = selectTrack(latest.available_tracks, lang, preferManual, preferSource);
  if (!selected) return null;

  const match = loaded.find(
    (item) =>
      item.language === selected.code && item.source_type === selected.source_type
  );
  return match ? { ...match, cached: true } : null;
}

async function saveTranscriptToCache(
  kv: KVNamespace,
  resp: TranscriptResponse
): Promise<void> {
  const key = buildCacheKey(resp.video_id, resp.language, resp.source_type);
  await kv.put(key, JSON.stringify({ ...resp, cached: false }), {
    expirationTtl: CACHE_TTL_SECONDS,
  });

  const existing =
    ((await kv.get(HISTORY_INDEX_KEY, "json")) as HistoryItem[] | null) || [];
  const nextItem: HistoryItem = {
    video_id: resp.video_id,
    title: resp.title,
    channel: resp.channel,
    thumbnail_url: resp.thumbnail_url,
    duration_seconds: resp.duration_seconds,
    language: resp.language,
    language_name: resp.language_name,
    source_type: resp.source_type,
    word_count: resp.stats.word_count,
    segment_count: resp.stats.segment_count,
    estimated_wpm: resp.stats.estimated_wpm,
    extracted_at: resp.extracted_at,
  };

  const filtered = existing.filter((item) => item.video_id !== resp.video_id);
  const updated = [nextItem, ...filtered].slice(0, 100);
  await kv.put(HISTORY_INDEX_KEY, JSON.stringify(updated));
}

async function listHistory(kv: KVNamespace): Promise<HistoryItem[]> {
  const items =
    ((await kv.get(HISTORY_INDEX_KEY, "json")) as HistoryItem[] | null) || [];
  return items.sort((a, b) => b.extracted_at.localeCompare(a.extracted_at));
}

async function deleteHistoryVideo(kv: KVNamespace, videoId: string): Promise<boolean> {
  const listed = await kv.list({ prefix: `tx:${videoId}__` });
  const existing =
    ((await kv.get(HISTORY_INDEX_KEY, "json")) as HistoryItem[] | null) || [];
  const hadHistory = existing.some((item) => item.video_id === videoId);

  if (!listed.keys.length && !hadHistory) return false;

  for (const key of listed.keys) {
    await kv.delete(key.name);
  }
  if (hadHistory) {
    const filtered = existing.filter((item) => item.video_id !== videoId);
    await kv.put(HISTORY_INDEX_KEY, JSON.stringify(filtered));
  }
  return true;
}

const worker = {
  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // API Routes
    if (pathname.startsWith("/api/")) {
      try {
        const backendOrigin = resolveBackendOrigin(env);

        if (backendOrigin) {
          if (pathname === "/api/health" && request.method === "GET") {
            const proxied = await proxyToBackend(request, backendOrigin, env, {
              timeoutMs: 8000,
            });
            if (!proxied.offline && proxied.response && proxied.response.ok) {
              return jsonResponse(
                { status: "ok", mode: "tunnel", tunnel_online: true },
                200,
                { "X-Backend-Mode": "tunnel" }
              );
            }
            return jsonResponse(
              { status: "ok", mode: "cloudflare-fallback", tunnel_online: false },
              200,
              { "X-Backend-Mode": "cloudflare-fallback" }
            );
          }

          if (pathname === "/api/whisper/status" && request.method === "GET") {
            const proxied = await proxyToBackend(request, backendOrigin, env, {
              timeoutMs: 8000,
            });
            if (!proxied.offline && proxied.response) {
              return withBackendModeHeader(proxied.response, "tunnel");
            }
            return jsonResponse(
              {
                available: false,
                device: "unavailable",
                compute_type: "none",
                model_name: "tunnel-offline",
                gpu_name: null,
              },
              200,
              { "X-Backend-Mode": "cloudflare-fallback" }
            );
          }

          if (pathname === "/api/whisper/transcribe" && request.method === "POST") {
            const bodyText = await request.text();
            const proxied = await proxyToBackend(request, backendOrigin, env, {
              timeoutMs: 15000,
              bodyText,
            });
            if (!proxied.offline && proxied.response) {
              return withBackendModeHeader(proxied.response, "tunnel");
            }
            return jsonResponse(
              {
                detail:
                  "Local GPU Whisper AI tunnel is currently offline. Run '.\\start.ps1 -Tunnel' on your PC to enable RTX 3050 Whisper AI.",
              },
              503,
              { "X-Backend-Mode": "cloudflare-fallback" }
            );
          }

          if (pathname.startsWith("/api/whisper/jobs/") && request.method === "GET") {
            const proxied = await proxyToBackend(request, backendOrigin, env, {
              timeoutMs: 15000,
            });
            if (!proxied.offline && proxied.response) {
              if (proxied.response.ok && env.TRANSCRIPT_CACHE) {
                const clone = proxied.response.clone();
                scheduleBackground(
                  ctx,
                  clone
                    .json()
                    .then((job) => {
                      const typed = job as {
                        status?: string;
                        result?: TranscriptResponse | null;
                      };
                      if (
                        typed.status === "completed" &&
                        typed.result &&
                        typed.result.video_id &&
                        Array.isArray(typed.result.segments)
                      ) {
                        return saveTranscriptToCache(env.TRANSCRIPT_CACHE, typed.result);
                      }
                      return undefined;
                    })
                );
              }
              return withBackendModeHeader(proxied.response, "tunnel");
            }
            return jsonResponse(
              {
                detail:
                  "Lost connection to local Whisper AI tunnel. Make sure '.\\start.ps1 -Tunnel' is still running on your PC.",
              },
              503,
              { "X-Backend-Mode": "cloudflare-fallback" }
            );
          }

          if (pathname === "/api/transcript" && request.method === "POST") {
            const bodyText = await request.text();
            const proxied = await proxyToBackend(request, backendOrigin, env, {
              timeoutMs: 45000,
              bodyText,
            });
            if (!proxied.offline && proxied.response) {
              if (proxied.response.ok && env.TRANSCRIPT_CACHE) {
                const clone = proxied.response.clone();
                scheduleBackground(
                  ctx,
                  clone.json().then((data) => {
                    const typed = data as TranscriptResponse;
                    if (typed && typed.video_id && Array.isArray(typed.segments)) {
                      return saveTranscriptToCache(env.TRANSCRIPT_CACHE, typed);
                    }
                    return undefined;
                  })
                );
              }
              return withBackendModeHeader(proxied.response, "tunnel");
            }

            // Tunnel is offline -> serve from KV cache if already mirrored
            let payload: {
              url?: string;
              lang?: string;
              prefer_manual?: boolean;
              prefer_source?: SourceType | null;
              force_refresh?: boolean;
            } | null = null;
            try {
              payload = JSON.parse(bodyText);
            } catch {
              payload = null;
            }

            if (payload && typeof payload.url === "string" && !payload.force_refresh && env.TRANSCRIPT_CACHE) {
              const videoId = extractVideoId(payload.url);
              const lang =
                typeof payload.lang === "string" && payload.lang.trim()
                  ? payload.lang.trim()
                  : "en";
              const preferManual = payload.prefer_manual !== false;
              const preferSource = payload.prefer_source ?? null;
              const cached = await getCachedTranscript(
                env.TRANSCRIPT_CACHE,
                videoId,
                lang,
                preferManual,
                preferSource
              );
              if (cached) {
                return jsonResponse(cached, 200, {
                  "X-Backend-Mode": "cloudflare-kv-fallback",
                });
              }
            }

            return jsonResponse(
              {
                detail:
                  "Local backend tunnel is currently offline. Start '.\\start.ps1 -Tunnel' on your PC to extract new videos (cached videos in History still work).",
              },
              503,
              { "X-Backend-Mode": "cloudflare-fallback" }
            );
          }

          if (pathname === "/api/history" && request.method === "GET") {
            const proxied = await proxyToBackend(request, backendOrigin, env, {
              timeoutMs: 10000,
            });
            if (!proxied.offline && proxied.response) {
              return withBackendModeHeader(proxied.response, "tunnel");
            }
            const items = env.TRANSCRIPT_CACHE
              ? await listHistory(env.TRANSCRIPT_CACHE)
              : [];
            return jsonResponse({ items }, 200, {
              "X-Backend-Mode": "cloudflare-kv-fallback",
            });
          }

          if (pathname.startsWith("/api/history/") && request.method === "DELETE") {
            const videoId = decodeURIComponent(pathname.slice("/api/history/".length));
            const proxied = await proxyToBackend(request, backendOrigin, env, {
              timeoutMs: 10000,
            });
            if (!proxied.offline && proxied.response) {
              if (proxied.response.ok && env.TRANSCRIPT_CACHE && isValidVideoId(videoId)) {
                scheduleBackground(ctx, deleteHistoryVideo(env.TRANSCRIPT_CACHE, videoId));
              }
              return withBackendModeHeader(proxied.response, "tunnel");
            }
            if (isValidVideoId(videoId) && env.TRANSCRIPT_CACHE) {
              const deleted = await deleteHistoryVideo(env.TRANSCRIPT_CACHE, videoId);
              if (deleted) {
                return jsonResponse({ deleted: true, video_id: videoId }, 200, {
                  "X-Backend-Mode": "cloudflare-kv-fallback",
                });
              }
            }
            return jsonResponse(
              {
                detail:
                  "Local backend tunnel is currently offline. Start '.\\start.ps1 -Tunnel' on your PC to manage local history.",
              },
              503,
              { "X-Backend-Mode": "cloudflare-fallback" }
            );
          }

          // Generic passthrough for any additional /api/* endpoints when tunnel is configured
          const genericProxied = await proxyToBackend(request, backendOrigin, env, {
            timeoutMs: 15000,
          });
          if (!genericProxied.offline && genericProxied.response) {
            return withBackendModeHeader(genericProxied.response, "tunnel");
          }
          return jsonResponse(
            {
              detail:
                "Local backend tunnel is currently offline. Start '.\\start.ps1 -Tunnel' on your PC.",
            },
            503,
            { "X-Backend-Mode": "cloudflare-fallback" }
          );
        }

        // Direct Cloudflare Worker fallback (when BACKEND_ORIGIN is not configured)
        if (pathname === "/api/health" && request.method === "GET") {
          return jsonResponse({ status: "ok", mode: "cloudflare-direct", tunnel_online: false });
        }

        if (pathname === "/api/whisper/status" && request.method === "GET") {
          return jsonResponse({
            available: false,
            device: "unavailable",
            compute_type: "none",
            model_name: "local-gpu-only",
            gpu_name: null,
          });
        }

        if (
          (pathname === "/api/whisper/transcribe" && request.method === "POST") ||
          (pathname.startsWith("/api/whisper/jobs/") && request.method === "GET")
        ) {
          return jsonResponse(
            {
              detail:
                "Local GPU Whisper AI is only available when running locally via '.\\start.ps1' or via Cloudflare Tunnel ('.\\start.ps1 -Tunnel').",
            },
            503
          );
        }

        if (pathname === "/api/transcript" && request.method === "POST") {
          const payload = (await request.json().catch(() => null)) as {
            url?: string;
            lang?: string;
            prefer_manual?: boolean;
            prefer_source?: SourceType | null;
            force_refresh?: boolean;
          } | null;

          if (!payload || typeof payload.url !== "string") {
            return jsonResponse({ detail: "Request body must include a valid 'url' field." }, 400);
          }

          const videoId = extractVideoId(payload.url);
          const lang =
            typeof payload.lang === "string" && payload.lang.trim()
              ? payload.lang.trim()
              : "en";
          const preferManual = payload.prefer_manual !== false;
          const preferSource = payload.prefer_source ?? null;
          const forceRefresh = Boolean(payload.force_refresh);

          if (!forceRefresh && env.TRANSCRIPT_CACHE) {
            const cached = await getCachedTranscript(
              env.TRANSCRIPT_CACHE,
              videoId,
              lang,
              preferManual,
              preferSource
            );
            if (cached) return jsonResponse(cached);
          }

          const live = await fetchLiveTranscript(videoId, lang, preferManual, preferSource);
          if (env.TRANSCRIPT_CACHE) {
            await saveTranscriptToCache(env.TRANSCRIPT_CACHE, live);
          }
          return jsonResponse(live);
        }

        if (pathname === "/api/history" && request.method === "GET") {
          const items = env.TRANSCRIPT_CACHE
            ? await listHistory(env.TRANSCRIPT_CACHE)
            : [];
          return jsonResponse({ items });
        }

        if (pathname.startsWith("/api/history/") && request.method === "DELETE") {
          const videoId = decodeURIComponent(pathname.slice("/api/history/".length));
          if (!isValidVideoId(videoId)) {
            return jsonResponse(
              { detail: `No cached transcript found for video '${videoId}'.` },
              404
            );
          }
          const deleted = env.TRANSCRIPT_CACHE
            ? await deleteHistoryVideo(env.TRANSCRIPT_CACHE, videoId)
            : false;
          if (!deleted) {
            return jsonResponse(
              { detail: `No cached transcript found for video '${videoId}'.` },
              404
            );
          }
          return jsonResponse({ deleted: true, video_id: videoId });
        }

        return jsonResponse({ detail: "Not found" }, 404);
      } catch (err) {
        if (err instanceof HttpError) {
          return jsonResponse({ detail: err.message }, err.status);
        }
        const message = err instanceof Error ? err.message : "Unexpected internal server error";
        return jsonResponse({ detail: message }, 502);
      }
    }

    // Serve static Next.js build assets for all non-API routes
    return env.ASSETS.fetch(request);
  },
};

export default worker;
