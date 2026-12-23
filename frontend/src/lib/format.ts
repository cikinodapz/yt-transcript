import type {
  AvailableTrack,
  ExportOptions,
  SourceType,
  TranscriptResponse,
  TranscriptSegment,
} from "@/types/transcript";

export const DEFAULT_OPENING_HEADER =
  "Berikut adalah transkrip lengkap dari video tersebut untuk keperluan shadowing Anda:";

/**
 * Strips bracketed non-speech cue tags such as [Music], [Applause], [Laughter],
 * or musical note markers ONLY when the user explicitly toggles `hideNonSpeechTags` ON.
 * Never alters spoken words.
 */
export function stripNonSpeechTags(text: string): string {
  // Remove bracketed cues like [Music], [Applause], [Laughter], [Cheering], etc.
  // and standalone musical note symbols. Preserve all spoken words verbatim.
  const cleaned = text
    .replace(/\[[^\]\r\n]{1,40}\]/g, "")
    .replace(/[♪♫]+/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned;
}

export interface DisplaySegment {
  /** Original 0-based index in `transcript.segments` */
  index: number;
  segment: TranscriptSegment;
  /** Exact verbatim text (or bracket-tag-filtered when hideNonSpeechTags is ON) */
  displayText: string;
}

/**
 * Produces displayable rows while strictly preserving 100% verbatim words
 * when `hideNonSpeechTags` is false (the default).
 */
export function getDisplaySegments(
  segments: TranscriptSegment[],
  hideNonSpeechTags: boolean
): DisplaySegment[] {
  if (!hideNonSpeechTags) {
    return segments.map((segment, index) => ({
      index,
      segment,
      displayText: segment.text,
    }));
  }

  const result: DisplaySegment[] = [];
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    const displayText = stripNonSpeechTags(segment.text);
    if (displayText.length > 0) {
      result.push({ index: i, segment, displayText });
    }
  }
  return result;
}

export interface SegmentRange {
  startIndex: number;
  endIndex: number;
}

/**
 * Formats transcript text strictly verbatim according to user toggles.
 * Default: opening header + `\n` + `${timestamp} ${text}` lines.
 */
export function formatTranscriptText(
  segments: TranscriptSegment[],
  options: ExportOptions,
  range?: SegmentRange
): { text: string; lineCount: number; wordCount: number } {
  const start = range ? Math.max(0, Math.min(range.startIndex, range.endIndex)) : 0;
  const end = range
    ? Math.min(segments.length - 1, Math.max(range.startIndex, range.endIndex))
    : segments.length - 1;

  const sliced =
    segments.length === 0 ? [] : segments.slice(start, end + 1);
  const rows = getDisplaySegments(sliced, options.hideNonSpeechTags);

  let body: string;
  if (options.includeTimestamps) {
    body = rows
      .map((r) => `${r.segment.timestamp} ${r.displayText}`)
      .join("\n");
  } else {
    body = rows.map((r) => r.displayText).join(" ");
  }

  const text =
    options.includeHeader && body.length > 0
      ? `${DEFAULT_OPENING_HEADER}\n${body}`
      : body;

  const wordCount = rows.reduce((sum, r) => {
    const trimmed = r.displayText.trim();
    if (!trimmed) return sum;
    return sum + trimmed.split(/\s+/).length;
  }, 0);

  return { text, lineCount: rows.length, wordCount };
}

/**
 * Builds a clean Markdown export with metadata header and 100% verbatim transcript body.
 */
export function formatTranscriptMarkdown(
  transcript: TranscriptResponse,
  options: ExportOptions,
  range?: SegmentRange
): string {
  const { text } = formatTranscriptText(transcript.segments, options, range);
  const sourceLabel =
    transcript.source_type === "manual"
      ? "Manual Caption"
      : transcript.source_type === "whisper_ai"
        ? "Whisper AI (Local Audio)"
        : "Auto-Generated";
  const rangeNote = range
    ? `- **Range:** ${transcript.segments[range.startIndex]?.timestamp ?? "0:00"} – ${transcript.segments[range.endIndex]?.timestamp ?? ""}\n`
    : "";

  return [
    `# ${transcript.title}`,
    "",
    `- **Channel:** ${transcript.channel}`,
    `- **Video URL:** https://www.youtube.com/watch?v=${transcript.video_id}`,
    `- **Duration:** ${formatDuration(transcript.duration_seconds)}`,
    `- **Track:** ${transcript.language_name} (${sourceLabel})`,
    `- **Stats:** ${transcript.stats.word_count.toLocaleString()} words · ${transcript.stats.segment_count.toLocaleString()} segments · ${transcript.stats.estimated_wpm} WPM`,
    rangeNote.trimEnd(),
    "",
    "---",
    "",
    text,
    "",
  ]
    .filter((line, idx, arr) => !(line === "" && idx > 0 && arr[idx - 1] === "" && idx === 8))
    .join("\n");
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) {
    const mm = String(minutes).padStart(2, "0");
    return `${hours}:${mm}:${ss}`;
  }
  return `${minutes}:${ss}`;
}

export interface WpmPaceInfo {
  label: string;
  shortLabel: string;
  badgeClass: string;
}

export function getWpmPace(wpm: number): WpmPaceInfo {
  if (wpm <= 0) {
    return {
      label: "Pace N/A",
      shortLabel: "N/A",
      badgeClass:
        "bg-muted text-muted-foreground border-border",
    };
  }
  if (wpm < 115) {
    return {
      label: "Slow · Beginner Friendly",
      shortLabel: "Slow",
      badgeClass:
        "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
    };
  }
  if (wpm <= 155) {
    return {
      label: "Normal · Ideal Shadowing",
      shortLabel: "Ideal Pace",
      badgeClass:
        "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25",
    };
  }
  if (wpm <= 185) {
    return {
      label: "Brisk · Intermediate+",
      shortLabel: "Brisk",
      badgeClass:
        "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25",
    };
  }
  return {
    label: "Fast · Advanced",
    shortLabel: "Fast",
    badgeClass:
      "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25",
  };
}

/**
 * Binary search O(log n) to locate the active segment at `currentTime`.
 * Handles multi-hour transcripts with thousands of rows without linear scans.
 */
export function findActiveSegmentIndex(
  segments: TranscriptSegment[],
  currentTime: number
): number {
  const n = segments.length;
  if (n === 0 || currentTime < 0) return -1;
  if (currentTime < segments[0].start) return -1;

  let lo = 0;
  let hi = n - 1;
  let ans = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (segments[mid].start <= currentTime + 0.05) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export function resolveTrackSourceType(
  track: Pick<AvailableTrack, "is_generated" | "source_type">
): SourceType {
  if (track.source_type) return track.source_type;
  return track.is_generated ? "auto_generated" : "manual";
}

export function isEnglishCode(code: string | null | undefined): boolean {
  if (!code) return false;
  return /^en([-_]|$)/i.test(code.trim());
}

export function trackKey(
  track: Pick<AvailableTrack, "code" | "is_generated" | "source_type">
): string {
  return `${track.code}::${resolveTrackSourceType(track)}`;
}

export function parseTrackKey(key: string): {
  code: string;
  is_generated: boolean;
  source_type: SourceType;
} {
  const [code, kind] = key.split("::");
  if (kind === "whisper_ai") {
    return { code: code || "en", is_generated: true, source_type: "whisper_ai" };
  }
  if (kind === "auto" || kind === "auto_generated") {
    return {
      code: code || "en",
      is_generated: true,
      source_type: "auto_generated",
    };
  }
  return { code: code || "en", is_generated: false, source_type: "manual" };
}

export function buildSafeFilename(
  title: string,
  videoId: string,
  ext: "txt" | "md"
): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const base = slug ? `${slug}-${videoId}` : `transcript-${videoId}`;
  return `${base}.${ext}`;
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "-9999px";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function formatRelativeTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
