"use client";

import * as React from "react";
import {
  AlertCircle,
  AudioLines,
  Bookmark,
  BookOpen,
  Captions,
  Clock,
  Columns2,
  Cpu,
  History,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { UrlInputBar } from "@/components/UrlInputBar";
import { VideoMetaCard } from "@/components/VideoMetaCard";
import { ExportToolbar } from "@/components/ExportToolbar";
import { LayoutCustomizer } from "@/components/LayoutCustomizer";
import {
  ShadowingPlayer,
  type ShadowingPlayerHandle,
} from "@/components/ShadowingPlayer";
import { TeleprompterViewer } from "@/components/TeleprompterViewer";
import { TranscriptViewer } from "@/components/TranscriptViewer";
import { HistorySidebar } from "@/components/HistorySidebar";
import { TopicPacks } from "@/components/TopicPacks";
import { SavedLinesDrawer } from "@/components/SavedLinesDrawer";
import {
  ApiError,
  checkHealth,
  deleteHistoryItem,
  fetchHistory,
  fetchTranscript,
  fetchWhisperStatus,
  pollWhisperJob,
  startWhisperTranscription,
} from "@/lib/api";
import {
  findActiveSegmentIndex,
  formatDuration,
  isEnglishCode,
  resolveTrackSourceType,
  trackKey,
} from "@/lib/format";
import {
  addCustomVideoTag,
  HISTORY_TAGS_STORAGE_KEY,
  isLineSaved,
  loadHistoryTags,
  loadSavedLines,
  removeSavedLine,
  SAVED_LINES_STORAGE_KEY,
  saveHistoryTags,
  saveSavedLines,
  toggleSavedLine,
  toggleVideoTag,
} from "@/lib/practiceStorage";
import {
  DEFAULT_LAYOUT_CONFIG,
  type ExportOptions,
  type HistoryItem,
  type HistoryTagMap,
  type LoopRange,
  type SavedLineItem,
  type ShadowingLayoutPreset,
  type SourceType,
  type SplitRatio,
  type StudioLayoutConfig,
  type StudioMode,
  type TranscriptFontSize,
  type TranscriptResponse,
  type TranscriptSegment,
  type WhisperJobResponse,
  type WhisperStatusResponse,
} from "@/types/transcript";

const EMPTY_HISTORY_TAGS: HistoryTagMap = {};
const EMPTY_SAVED_LINES: SavedLineItem[] = [];

function findMatchingSegmentIndex(
  segments: TranscriptSegment[],
  targetStart: number,
  targetText?: string
): number {
  if (segments.length === 0) return -1;

  let bestNearIdx = -1;
  let bestNearDiff = Number.POSITIVE_INFINITY;
  for (let i = 0; i < segments.length; i++) {
    const diff = Math.abs(segments[i].start - targetStart);
    if (diff <= 0.35) {
      if (targetText && segments[i].text === targetText) {
        return i;
      }
      if (diff < bestNearDiff) {
        bestNearDiff = diff;
        bestNearIdx = i;
      }
    }
  }
  if (bestNearIdx >= 0) return bestNearIdx;
  return findActiveSegmentIndex(segments, targetStart);
}

const VALID_PRESETS = new Set<ShadowingLayoutPreset>([
  "split-left",
  "split-right",
  "theater",
  "teleprompter",
  "mini-float",
]);
const VALID_RATIOS = new Set<SplitRatio>(["compact", "balanced", "wide"]);
const VALID_FONTS = new Set<TranscriptFontSize>(["sm", "md", "lg", "xl"]);

function parseStoredLayoutConfig(raw: string | null): StudioLayoutConfig {
  if (!raw) return DEFAULT_LAYOUT_CONFIG;
  try {
    const parsed = JSON.parse(raw) as Partial<StudioLayoutConfig>;
    return {
      preset:
        parsed.preset && VALID_PRESETS.has(parsed.preset)
          ? parsed.preset
          : DEFAULT_LAYOUT_CONFIG.preset,
      splitRatio:
        parsed.splitRatio && VALID_RATIOS.has(parsed.splitRatio)
          ? parsed.splitRatio
          : DEFAULT_LAYOUT_CONFIG.splitRatio,
      fontSize:
        parsed.fontSize && VALID_FONTS.has(parsed.fontSize)
          ? parsed.fontSize
          : DEFAULT_LAYOUT_CONFIG.fontSize,
      zenTop:
        typeof parsed.zenTop === "boolean"
          ? parsed.zenTop
          : DEFAULT_LAYOUT_CONFIG.zenTop,
    };
  } catch {
    return DEFAULT_LAYOUT_CONFIG;
  }
}

export function StudioApp() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  // Connection & history state
  const [apiStatus, setApiStatus] = React.useState<
    "checking" | "online" | "offline"
  >("checking");
  const [whisperStatus, setWhisperStatus] =
    React.useState<WhisperStatusResponse | null>(null);
  const [alwaysEnglishOverride, setAlwaysEnglishOverride] = React.useState<
    boolean | null
  >(null);
  const storedAlwaysEnglish = React.useSyncExternalStore(
    () => () => {},
    () => {
      try {
        return window.localStorage.getItem("verbatim:alwaysEnglish") !== "false";
      } catch {
        return true;
      }
    },
    () => true
  );
  const alwaysEnglish = alwaysEnglishOverride ?? storedAlwaysEnglish;
  const [whisperJob, setWhisperJob] =
    React.useState<WhisperJobResponse | null>(null);
  const [whisperNotice, setWhisperNotice] = React.useState<string | null>(null);
  const [historyItems, setHistoryItems] = React.useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = React.useState(false);
  const [historyError, setHistoryError] = React.useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [savedLinesOpen, setSavedLinesOpen] = React.useState(false);

  // SSR-safe localStorage state for history tags & saved difficult lines
  const [historyTagsOverride, setHistoryTagsOverride] =
    React.useState<HistoryTagMap | null>(null);
  const storedHistoryTagsRaw = React.useSyncExternalStore(
    () => () => {},
    () => {
      try {
        return window.localStorage.getItem(HISTORY_TAGS_STORAGE_KEY);
      } catch {
        return null;
      }
    },
    () => null
  );
  const historyTags = React.useMemo<HistoryTagMap>(
    () =>
      historyTagsOverride ??
      (storedHistoryTagsRaw ? loadHistoryTags() : EMPTY_HISTORY_TAGS),
    [historyTagsOverride, storedHistoryTagsRaw]
  );

  const [savedLinesOverride, setSavedLinesOverride] = React.useState<
    SavedLineItem[] | null
  >(null);
  const storedSavedLinesRaw = React.useSyncExternalStore(
    () => () => {},
    () => {
      try {
        return window.localStorage.getItem(SAVED_LINES_STORAGE_KEY);
      } catch {
        return null;
      }
    },
    () => null
  );
  const savedLines = React.useMemo<SavedLineItem[]>(
    () =>
      savedLinesOverride ??
      (storedSavedLinesRaw ? loadSavedLines() : EMPTY_SAVED_LINES),
    [savedLinesOverride, storedSavedLinesRaw]
  );

  const savedLineIds = React.useMemo(
    () => new Set(savedLines.map((item) => item.id)),
    [savedLines]
  );

  const updateHistoryTags = React.useCallback(
    (updater: (current: HistoryTagMap) => HistoryTagMap) => {
      setHistoryTagsOverride((prev) => {
        const base = prev ?? loadHistoryTags();
        const next = updater(base);
        saveHistoryTags(next);
        return next;
      });
    },
    []
  );

  const updateSavedLines = React.useCallback(
    (updater: (current: SavedLineItem[]) => SavedLineItem[]) => {
      setSavedLinesOverride((prev) => {
        const base = prev ?? loadSavedLines();
        const next = updater(base);
        saveSavedLines(next);
        return next;
      });
    },
    []
  );

  // Extraction state
  const [urlInput, setUrlInput] = React.useState("");
  const [transcript, setTranscript] = React.useState<TranscriptResponse | null>(
    null
  );
  const [isLoading, setIsLoading] = React.useState(false);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  // View & export options (strict verbatim defaults matching target format)
  const [mode, setMode] = React.useState<StudioMode>("studio");
  const [layoutOverride, setLayoutOverride] =
    React.useState<StudioLayoutConfig | null>(null);
  const storedLayoutRaw = React.useSyncExternalStore(
    () => () => {},
    () => {
      try {
        return window.localStorage.getItem("verbatim:layoutConfig");
      } catch {
        return null;
      }
    },
    () => null
  );
  const layoutConfig = React.useMemo(
    () => layoutOverride ?? parseStoredLayoutConfig(storedLayoutRaw),
    [layoutOverride, storedLayoutRaw]
  );

  const handleLayoutChange = React.useCallback((next: StudioLayoutConfig) => {
    setLayoutOverride(next);
    try {
      window.localStorage.setItem("verbatim:layoutConfig", JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const [exportOptions, setExportOptions] = React.useState<ExportOptions>({
    includeTimestamps: true,
    includeHeader: true,
    hideNonSpeechTags: false,
  });

  // Playback & A-B loop state
  const [activeSegmentIndex, setActiveSegmentIndex] = React.useState<number>(-1);
  const [loopRange, setLoopRange] = React.useState<LoopRange>({
    startIndex: null,
    endIndex: null,
  });

  const playerRef = React.useRef<ShadowingPlayerHandle>(null);
  const playerWrapRef = React.useRef<HTMLDivElement>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const pendingSeekRef = React.useRef<{
    videoId: string;
    start: number;
    text?: string;
  } | null>(null);

  const handleToggleAlwaysEnglish = React.useCallback((checked: boolean) => {
    setAlwaysEnglishOverride(checked);
    try {
      window.localStorage.setItem("verbatim:alwaysEnglish", String(checked));
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const loadHistory = React.useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const data = await fetchHistory();
      setHistoryItems(data.items ?? []);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : "Could not load cached history. Check that the backend is reachable.";
      setHistoryError(msg);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  // Check backend health, Whisper GPU status, and load history on mount
  React.useEffect(() => {
    let active = true;
    checkHealth()
      .then(() => {
        if (active) setApiStatus("online");
      })
      .catch(() => {
        if (active) setApiStatus("offline");
      });
    fetchWhisperStatus()
      .then((status) => {
        if (active) setWhisperStatus(status);
      })
      .catch(() => {
        // Whisper status optional if backend offline
      });
    fetchHistory()
      .then((data) => {
        if (active) setHistoryItems(data.items ?? []);
      })
      .catch(() => {
        // Backend might still be starting up
      });
    return () => {
      active = false;
    };
  }, []);

  const runWhisperTranscription = React.useCallback(
    async (
      targetUrl: string,
      opts?: {
        force_refresh?: boolean;
        reason?: string;
        controller?: AbortController;
      }
    ) => {
      const controller = opts?.controller ?? new AbortController();
      if (!opts?.controller) {
        abortRef.current?.abort();
        abortRef.current = controller;
      }

      setIsLoading(true);
      setErrorMessage(null);
      setWhisperNotice(opts?.reason ?? null);

      try {
        let job = await startWhisperTranscription(
          {
            url: targetUrl,
            lang: "en",
            force_refresh: Boolean(opts?.force_refresh),
          },
          controller.signal
        );
        setWhisperJob(job);

        while (job.status !== "completed" && job.status !== "failed") {
          await new Promise<void>((resolve, reject) => {
            const timer = window.setTimeout(resolve, 750);
            const onAbort = () => {
              window.clearTimeout(timer);
              reject(new DOMException("Aborted", "AbortError"));
            };
            if (controller.signal.aborted) {
              onAbort();
              return;
            }
            controller.signal.addEventListener("abort", onAbort, { once: true });
          });

          job = await pollWhisperJob(job.job_id, controller.signal);
          setWhisperJob(job);
        }

        if (job.status === "failed" || !job.result) {
          const msg = job.error || "Local Whisper AI transcription failed.";
          setErrorMessage(msg);
          toast.error("Whisper AI failed", { description: msg });
          return;
        }

        setTranscript(job.result);
        setApiStatus("online");
        setActiveSegmentIndex(-1);
        setLoopRange({ startIndex: null, endIndex: null });
        loadHistory();

        toast.success(
          job.result.cached
            ? "Loaded English (Whisper AI) from cache"
            : "Transcribed English with local Whisper AI",
          {
            description: `${job.result.stats.word_count.toLocaleString()} words · ${
              (job.device || "local").toUpperCase()
            }${job.model_name ? ` (${job.model_name})` : ""}`,
          }
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        const message =
          err instanceof ApiError
            ? err.detail
            : err instanceof Error
              ? err.message
              : "Failed to run local Whisper AI transcription.";
        setErrorMessage(message);
        toast.error("Whisper AI failed", { description: message });
      } finally {
        setWhisperJob(null);
        setWhisperNotice(null);
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [loadHistory]
  );

  const handleCancelWhisper = React.useCallback(() => {
    abortRef.current?.abort();
    setWhisperJob(null);
    setWhisperNotice(null);
    setIsLoading(false);
    setIsRefreshing(false);
    toast.info("Cancelled local Whisper AI transcription.");
  }, []);

  const runExtraction = React.useCallback(
    async (
      targetUrl: string,
      opts?: {
        lang?: string;
        prefer_manual?: boolean;
        prefer_source?: SourceType | null;
        force_refresh?: boolean;
        silentToast?: boolean;
        explicitTrackPick?: boolean;
      }
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const isForce = Boolean(opts?.force_refresh);
      const isDefaultEnglishRequest =
        !opts?.explicitTrackPick &&
        (!opts?.lang || isEnglishCode(opts.lang)) &&
        opts?.prefer_source !== "manual" &&
        opts?.prefer_source !== "auto_generated";

      if (isForce) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);
      setWhisperJob(null);
      setWhisperNotice(null);

      try {
        const res = await fetchTranscript(
          {
            url: targetUrl,
            ...(opts?.lang ? { lang: opts.lang } : {}),
            ...(opts?.prefer_manual !== undefined
              ? { prefer_manual: opts.prefer_manual }
              : { prefer_manual: true }),
            ...(opts?.prefer_source ? { prefer_source: opts.prefer_source } : {}),
            ...(isForce ? { force_refresh: true } : {}),
          },
          controller.signal
        );

        // If user wants Always English and YouTube only returned a non-English track (e.g. id/es),
        // automatically fall back to local GPU Whisper AI transcription from audio!
        if (
          isDefaultEnglishRequest &&
          !isEnglishCode(res.language) &&
          alwaysEnglish &&
          whisperStatus?.available
        ) {
          setTranscript(res);
          await runWhisperTranscription(
            `https://www.youtube.com/watch?v=${res.video_id}`,
            {
              reason: `No English captions on YouTube (found ${res.language_name}). Transcribing English from audio...`,
              controller,
            }
          );
          return;
        }

        setTranscript(res);
        setApiStatus("online");
        setActiveSegmentIndex(-1);
        setLoopRange({ startIndex: null, endIndex: null });
        loadHistory();

        if (!opts?.silentToast) {
          if (isForce) {
            toast.success("Transcript refreshed from YouTube", {
              description: `${res.stats.segment_count.toLocaleString()} verbatim lines · ${res.stats.word_count.toLocaleString()} words`,
            });
          } else {
            const sourceLabel =
              res.source_type === "manual"
                ? "Manual Caption"
                : res.source_type === "whisper_ai"
                  ? "Whisper AI"
                  : "Auto-Generated";
            toast.success(
              res.cached ? "Loaded from local cache" : "Transcript extracted",
              {
                description: `${res.language_name} (${sourceLabel}) · ${res.stats.word_count.toLocaleString()} words`,
              }
            );
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }

        // If subtitles are completely disabled / unavailable on YouTube (404),
        // automatically fall back to local GPU Whisper AI when Always English is enabled!
        if (
          err instanceof ApiError &&
          err.status === 404 &&
          isDefaultEnglishRequest &&
          alwaysEnglish &&
          whisperStatus?.available
        ) {
          await runWhisperTranscription(targetUrl, {
            reason:
              "YouTube subtitles are disabled for this video. Transcribing English from audio...",
            controller,
          });
          return;
        }

        const message =
          err instanceof ApiError
            ? err.detail
            : err instanceof Error
              ? err.message
              : "Failed to extract transcript.";
        setErrorMessage(message);
        if (err instanceof ApiError && err.status === 0) {
          setApiStatus("offline");
        }
        toast.error("Extraction failed", { description: message });
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [alwaysEnglish, whisperStatus, loadHistory, runWhisperTranscription]
  );

  const handleUrlSubmit = React.useCallback(
    (submittedUrl: string) => {
      pendingSeekRef.current = null;
      runExtraction(submittedUrl, { prefer_manual: true });
    },
    [runExtraction]
  );

  const handleSelectStarterVideo = React.useCallback(
    (videoId: string) => {
      pendingSeekRef.current = null;
      const targetUrl = `https://www.youtube.com/watch?v=${videoId}`;
      setUrlInput(targetUrl);
      runExtraction(targetUrl, { lang: "en", prefer_manual: true });
    },
    [runExtraction]
  );

  const handleTrackChange = React.useCallback(
    (track: { code: string; is_generated: boolean; source_type: SourceType }) => {
      if (!transcript) return;
      const targetUrl = `https://www.youtube.com/watch?v=${transcript.video_id}`;
      if (track.source_type === "whisper_ai") {
        runExtraction(targetUrl, {
          lang: track.code,
          prefer_manual: false,
          prefer_source: "whisper_ai",
          explicitTrackPick: true,
        });
        return;
      }
      runExtraction(targetUrl, {
        lang: track.code,
        prefer_manual: track.source_type === "manual",
        prefer_source: track.source_type,
        explicitTrackPick: true,
      });
    },
    [transcript, runExtraction]
  );

  const handleRefresh = React.useCallback(() => {
    if (!transcript) return;
    const targetUrl = `https://www.youtube.com/watch?v=${transcript.video_id}`;
    if (transcript.source_type === "whisper_ai") {
      setIsRefreshing(true);
      runWhisperTranscription(targetUrl, {
        force_refresh: true,
        reason: "Re-transcribing English audio with local Whisper AI…",
      });
      return;
    }
    runExtraction(targetUrl, {
      lang: transcript.language,
      prefer_manual: transcript.source_type === "manual",
      prefer_source: transcript.source_type,
      force_refresh: true,
      explicitTrackPick: true,
    });
  }, [transcript, runExtraction, runWhisperTranscription]);

  const handleManualWhisperTranscribe = React.useCallback(
    (targetUrlOverride?: string) => {
      const targetUrl =
        targetUrlOverride ||
        (transcript
          ? `https://www.youtube.com/watch?v=${transcript.video_id}`
          : urlInput.trim());
      if (!targetUrl) return;
      runWhisperTranscription(targetUrl, {
        reason: "Transcribing English directly from video audio using local Whisper AI…",
      });
    },
    [transcript, urlInput, runWhisperTranscription]
  );

  const handleSelectHistory = React.useCallback(
    (item: HistoryItem) => {
      pendingSeekRef.current = null;
      const targetUrl = `https://www.youtube.com/watch?v=${item.video_id}`;
      setUrlInput(targetUrl);
      runExtraction(targetUrl, {
        lang: item.language,
        prefer_manual: item.source_type === "manual",
        prefer_source: item.source_type,
        explicitTrackPick: true,
      });
    },
    [runExtraction]
  );

  const handleToggleHistoryTag = React.useCallback(
    (videoId: string, tag: string) => {
      updateHistoryTags((current) => toggleVideoTag(current, videoId, tag));
    },
    [updateHistoryTags]
  );

  const handleAddCustomHistoryTag = React.useCallback(
    (videoId: string, rawTag: string) => {
      updateHistoryTags((current) => addCustomVideoTag(current, videoId, rawTag));
    },
    [updateHistoryTags]
  );

  const handleToggleSaveLine = React.useCallback(
    (segment: TranscriptSegment) => {
      if (!transcript) return;
      const alreadySaved = isLineSaved(
        savedLines,
        transcript.video_id,
        segment.start,
        segment.text
      );
      updateSavedLines((current) =>
        toggleSavedLine(current, {
          video_id: transcript.video_id,
          video_title: transcript.title,
          channel: transcript.channel,
          timestamp: segment.timestamp,
          start: segment.start,
          text: segment.text,
        })
      );
      if (alreadySaved) {
        toast.info(`Removed saved line at ${segment.timestamp}`);
      } else {
        toast.success(`Saved line at ${segment.timestamp}`);
      }
    },
    [transcript, savedLines, updateSavedLines]
  );

  const handleRemoveSavedLine = React.useCallback(
    (id: string) => {
      updateSavedLines((current) => removeSavedLine(current, id));
      toast.info("Removed saved line");
    },
    [updateSavedLines]
  );

  const handleClearAllSavedLines = React.useCallback(() => {
    updateSavedLines(() => []);
    toast.info("Cleared all saved lines");
  }, [updateSavedLines]);

  const handleJumpToSavedLine = React.useCallback(
    (item: SavedLineItem) => {
      setSavedLinesOpen(false);

      if (transcript && item.video_id === transcript.video_id) {
        const idx = findMatchingSegmentIndex(
          transcript.segments,
          item.start,
          item.text
        );
        setActiveSegmentIndex(idx);

        if (mode === "studio") {
          pendingSeekRef.current = null;
          playerRef.current?.seekTo(item.start, true);
        } else {
          pendingSeekRef.current = {
            videoId: item.video_id,
            start: item.start,
            text: item.text,
          };
          setMode("studio");
        }
        return;
      }

      pendingSeekRef.current = {
        videoId: item.video_id,
        start: item.start,
        text: item.text,
      };
      setMode("studio");
      const targetUrl = `https://www.youtube.com/watch?v=${item.video_id}`;
      setUrlInput(targetUrl);
      runExtraction(targetUrl, { prefer_manual: true });
    },
    [transcript, mode, runExtraction]
  );

  // Fulfill pending deep-seek once target transcript is loaded and studio player is ready
  React.useEffect(() => {
    const pending = pendingSeekRef.current;
    if (!pending || !transcript || mode !== "studio") return;
    if (transcript.video_id !== pending.videoId) return;

    const targetStart = pending.start;
    const idx = findMatchingSegmentIndex(
      transcript.segments,
      targetStart,
      pending.text
    );
    pendingSeekRef.current = null;
    setActiveSegmentIndex(idx);

    let cancelled = false;
    let settleTimer: number | null = null;
    let pollTimer: number | null = null;
    let attempts = 0;

    const scheduleSeek = (delayMs: number) => {
      settleTimer = window.setTimeout(() => {
        if (cancelled) return;
        playerRef.current?.seekTo(targetStart, true);
        setActiveSegmentIndex(idx);
      }, delayMs);
    };

    const isPlayerReady = () => {
      const playBtn = playerWrapRef.current?.querySelector<HTMLButtonElement>(
        'button[title="Play / Pause (Space)"]'
      );
      return Boolean(playBtn && !playBtn.disabled);
    };

    if (isPlayerReady()) {
      // Player iframe already mounted (e.g. switched from another video); let cueVideoById settle
      scheduleSeek(300);
    } else {
      pollTimer = window.setInterval(() => {
        if (cancelled) return;
        attempts += 1;
        if (isPlayerReady()) {
          if (pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
          }
          scheduleSeek(150);
        } else if (attempts >= 40) {
          if (pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
          }
          playerRef.current?.seekTo(targetStart, true);
        }
      }, 125);
    }

    return () => {
      cancelled = true;
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, [transcript, mode]);

  const handleDeleteHistory = React.useCallback(async (videoId: string) => {
    try {
      const res = await deleteHistoryItem(videoId);
      if (res.deleted) {
        setHistoryItems((prev) => prev.filter((item) => item.video_id !== videoId));
        toast.success("Removed from cached history");
      } else {
        toast.info("Item was already removed.");
      }
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.detail : "Failed to delete history item.";
      toast.error(msg);
    }
  }, []);

  const handleSeek = React.useCallback(
    (startSeconds: number, segmentIndex: number) => {
      setActiveSegmentIndex(segmentIndex);
      if (mode === "studio") {
        playerRef.current?.seekTo(startSeconds, true);
      }
    },
    [mode]
  );

  const handleSetLoopA = React.useCallback(
    (segmentIndex: number) => {
      setLoopRange((prev) => {
        if (prev.startIndex === segmentIndex) {
          return { ...prev, startIndex: null };
        }
        return { ...prev, startIndex: segmentIndex };
      });
      const ts = transcript?.segments[segmentIndex]?.timestamp;
      if (ts) {
        toast.info(`Loop A set at ${ts}`);
      }
    },
    [transcript]
  );

  const handleSetLoopB = React.useCallback(
    (segmentIndex: number) => {
      setLoopRange((prev) => {
        if (prev.endIndex === segmentIndex) {
          return { ...prev, endIndex: null };
        }
        return { ...prev, endIndex: segmentIndex };
      });
      const ts = transcript?.segments[segmentIndex]?.timestamp;
      if (ts) {
        toast.info(`Loop B set at ${ts}`);
      }
    },
    [transcript]
  );

  const handleClearLoop = React.useCallback(() => {
    setLoopRange({ startIndex: null, endIndex: null });
  }, []);

  const handleLoopSingleLine = React.useCallback(
    (segmentIndex: number) => {
      setLoopRange((prev) => {
        if (prev.startIndex === segmentIndex && prev.endIndex === segmentIndex) {
          toast.info("Cleared single-line loop");
          return { startIndex: null, endIndex: null };
        }
        const seg = transcript?.segments[segmentIndex];
        if (seg) {
          playerRef.current?.seekTo(seg.start, true);
          toast.info(`Looping line at ${seg.timestamp}`);
        }
        return { startIndex: segmentIndex, endIndex: segmentIndex };
      });
    },
    [transcript]
  );

  // Studio keyboard shortcuts (Space, [, ], /)
  React.useEffect(() => {
    if (!transcript) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (isEditable || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (mode === "studio" && e.key === " ") {
        e.preventDefault();
        playerRef.current?.togglePlay();
      } else if (mode === "studio" && e.key === "[") {
        e.preventDefault();
        playerRef.current?.nudge(-3);
      } else if (mode === "studio" && e.key === "]") {
        e.preventDefault();
        playerRef.current?.nudge(3);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [transcript, mode]);

  // Determine active track key for Select dropdown
  const activeTrackKey = React.useMemo(() => {
    if (!transcript || transcript.available_tracks.length === 0) return null;
    const exact = transcript.available_tracks.find(
      (t) =>
        t.code === transcript.language &&
        resolveTrackSourceType(t) === transcript.source_type
    );
    if (exact) return trackKey(exact);
    const sameLang = transcript.available_tracks.find(
      (t) => t.code === transcript.language
    );
    if (sameLang) return trackKey(sameLang);
    return trackKey(transcript.available_tracks[0]);
  }, [transcript]);

  const isViewingNonEnglish = Boolean(
    transcript && !isEnglishCode(transcript.language)
  );
  const cachedWhisperTrack = React.useMemo(() => {
    if (!transcript) return null;
    return (
      transcript.available_tracks.find(
        (t) =>
          isEnglishCode(t.code) && resolveTrackSourceType(t) === "whisper_ai"
      ) ?? null
    );
  }, [transcript]);

  const whisperProgressCard = whisperJob ? (
    <div className="rounded-xl border border-border bg-card px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          </span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-foreground">
                Local Whisper audio transcription (English)
              </p>
              <Badge
                variant="outline"
                className="border-border bg-muted/60 font-mono text-[10px] text-muted-foreground"
              >
                <Cpu aria-hidden="true" className="size-2.5" />
                {(whisperJob.device || whisperStatus?.device || "local").toUpperCase()}
                {whisperJob.model_name ? ` · ${whisperJob.model_name}` : ""}
              </Badge>
            </div>
            {whisperNotice && (
              <p className="text-xs text-muted-foreground">{whisperNotice}</p>
            )}
            <p className="text-xs font-medium text-foreground/85">
              {whisperJob.message}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={handleCancelWhisper}
          className="h-9 shrink-0 gap-1 px-2.5 text-xs text-muted-foreground hover:text-foreground sm:h-7 sm:px-2"
        >
          <X aria-hidden="true" className="size-3.5" />
          Cancel
        </Button>
      </div>
      <div className="mt-3 flex items-center gap-2.5">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-amber-600 transition-all duration-300 dark:bg-amber-400"
            style={{ width: `${Math.max(4, whisperJob.progress)}%` }}
          />
        </div>
        <span className="w-9 text-right font-mono text-xs font-medium text-foreground tabular-nums">
          {whisperJob.progress}%
        </span>
      </div>
    </div>
  ) : null;

  // Compute dynamic layout classes while keeping ShadowingPlayer at stable tree index 0
  // so switching between ALL 5 presets never unmounts or interrupts YouTube playback!
  const studioLayoutClasses = React.useMemo(() => {
    const { preset, splitRatio, zenTop } = layoutConfig;
    const isSplit = preset === "split-left" || preset === "split-right";
    const isRight = preset === "split-right";

    const splitColsLeft: Record<SplitRatio, string> = {
      compact: "lg:grid-cols-[minmax(320px,35%)_1fr]",
      balanced: "lg:grid-cols-[minmax(360px,42%)_1fr]",
      wide: "lg:grid-cols-[minmax(420px,52%)_1fr]",
    };
    const splitColsRight: Record<SplitRatio, string> = {
      compact: "lg:grid-cols-[1fr_minmax(320px,35%)]",
      balanced: "lg:grid-cols-[1fr_minmax(360px,42%)]",
      wide: "lg:grid-cols-[1fr_minmax(420px,52%)]",
    };
    const theaterVideoWidth: Record<SplitRatio, string> = {
      compact: "max-w-lg",
      balanced: "max-w-2xl",
      wide: "max-w-4xl",
    };

    if (isSplit) {
      return {
        container: `grid grid-cols-1 gap-4 lg:items-start ${
          isRight ? splitColsRight[splitRatio] : splitColsLeft[splitRatio]
        }`,
        playerWrap: `space-y-2.5 lg:sticky lg:top-[72px] ${
          isRight ? "lg:order-2" : "lg:order-1"
        }`,
        transcriptWrap: `min-w-0 lg:sticky lg:top-[72px] ${
          isRight ? "lg:order-1" : "lg:order-2"
        }`,
        playerVariant: "default" as const,
        scrollAlign: "upper" as const,
        viewerHeight: zenTop
          ? "min-h-[440px] lg:h-[calc(100vh-124px)] lg:min-h-[460px]"
          : "min-h-[420px] lg:h-[calc(100vh-92px)] lg:min-h-[460px]",
        showShortcutsHint: true,
      };
    }

    if (preset === "theater") {
      return {
        container: "flex flex-col gap-3",
        playerWrap: `mx-auto w-full space-y-2 ${theaterVideoWidth[splitRatio]}`,
        transcriptWrap: "mx-auto w-full max-w-5xl",
        playerVariant: "theater" as const,
        scrollAlign: "top" as const,
        viewerHeight: zenTop
          ? "h-[44vh] min-h-[300px]"
          : "h-[40vh] min-h-[280px]",
        showShortcutsHint: false,
      };
    }

    if (preset === "teleprompter") {
      return {
        container:
          "grid grid-cols-1 gap-4 lg:grid-cols-[minmax(320px,36%)_1fr] lg:items-start",
        playerWrap: "space-y-2.5 lg:sticky lg:top-[72px]",
        transcriptWrap: "min-w-0 lg:sticky lg:top-[72px]",
        playerVariant: "default" as const,
        scrollAlign: "upper" as const,
        viewerHeight: zenTop
          ? "min-h-[440px] lg:h-[calc(100vh-124px)] lg:min-h-[460px]"
          : "min-h-[420px] lg:h-[calc(100vh-92px)] lg:min-h-[460px]",
        showShortcutsHint: true,
      };
    }

    // mini-float
    return {
      container: "relative",
      playerWrap:
        "fixed inset-x-3 bottom-3 z-40 sm:left-auto sm:right-4 sm:bottom-4 sm:w-[344px]",
      transcriptWrap: "mx-auto w-full max-w-5xl pb-64 sm:pb-64",
      playerVariant: "mini" as const,
      scrollAlign: "upper" as const,
      viewerHeight: zenTop
        ? "min-h-[540px] lg:h-[calc(100vh-116px)]"
        : "min-h-[520px] lg:h-[calc(100vh-220px)]",
      showShortcutsHint: false,
    };
  }, [layoutConfig]);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {/* Sticky Minimal Studio Header */}
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setTranscript(null);
                setErrorMessage(null);
              }}
              className="flex min-h-11 items-center gap-2 rounded-md text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0"
            >
              <span className="flex size-8 items-center justify-center rounded-lg bg-foreground text-background">
                <AudioLines aria-hidden="true" className="size-4" />
              </span>
              <div className="leading-tight">
                <span className="block text-sm font-semibold tracking-tight">
                  Verbatim
                </span>
                <span className="hidden text-[11px] text-muted-foreground sm:block">
                  English shadowing studio
                </span>
              </div>
            </button>
          </div>

          {/* Center: Mode Switcher (when a transcript is loaded) */}
          {transcript && (
            <Tabs
              value={mode}
              onValueChange={(val) => {
                if (val === "studio" || val === "reader") {
                  setMode(val);
                }
              }}
              className="hidden sm:block"
            >
              <TabsList className="h-8">
                <TabsTrigger value="studio" className="gap-1.5 px-2.5 text-xs">
                  <Columns2 aria-hidden="true" className="size-3.5" />
                  Shadowing studio
                </TabsTrigger>
                <TabsTrigger value="reader" className="gap-1.5 px-2.5 text-xs">
                  <BookOpen aria-hidden="true" className="size-3.5" />
                  Reader / Copy
                </TabsTrigger>
              </TabsList>
            </Tabs>
          )}

          {/* Right Controls: Layout Customizer + Zen + System Status + History + Theme */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {transcript && mode === "studio" && (
              <>
                <LayoutCustomizer
                  config={layoutConfig}
                  onChange={handleLayoutChange}
                />
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant={layoutConfig.zenTop ? "secondary" : "outline"}
                        size="icon-sm"
                        className="size-10 sm:size-8"
                        onClick={() =>
                          handleLayoutChange({
                            ...layoutConfig,
                            zenTop: !layoutConfig.zenTop,
                          })
                        }
                        aria-label={
                          layoutConfig.zenTop
                            ? "Exit Zen focus mode"
                            : "Enter Zen focus mode"
                        }
                      />
                    }
                  >
                    {layoutConfig.zenTop ? (
                      <Minimize2 aria-hidden="true" className="size-3.5" />
                    ) : (
                      <Maximize2 aria-hidden="true" className="size-3.5" />
                    )}
                  </TooltipTrigger>
                  <TooltipContent>
                    {layoutConfig.zenTop
                      ? "Show URL bar, info card, and export toolbar"
                      : "Zen focus: hide top cards for full-height shadowing"}
                  </TooltipContent>
                </Tooltip>
              </>
            )}

            <Tooltip>
              <TooltipTrigger
                render={
                  <span className="hidden items-center gap-1.5 px-2 py-1 text-[11px] text-muted-foreground md:inline-flex" />
                }
              >
                <span
                  aria-hidden="true"
                  className={[
                    "size-1.5 rounded-full",
                    apiStatus === "online"
                      ? "bg-emerald-600 dark:bg-emerald-400"
                      : apiStatus === "offline"
                        ? "bg-amber-600 dark:bg-amber-400"
                        : "bg-muted-foreground/60",
                  ].join(" ")}
                />
                <span>
                  {apiStatus === "online"
                    ? whisperStatus?.available
                      ? `Ready (${whisperStatus.device === "cuda" ? "GPU" : "CPU"})`
                      : "Ready"
                    : apiStatus === "offline"
                      ? "API offline"
                      : "Checking..."}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {apiStatus === "online"
                  ? whisperStatus?.available
                    ? `Transcript API connected. Local Whisper (${whisperStatus.model_name}) ready on ${whisperStatus.gpu_name || whisperStatus.device.toUpperCase()}, no API key required.`
                    : "Transcript API connected."
                  : "Transcript API unreachable. Check your local backend or Cloudflare Tunnel."}
              </TooltipContent>
            </Tooltip>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSavedLinesOpen(true)}
              aria-label={
                savedLines.length > 0
                  ? `Open saved lines (${savedLines.length})`
                  : "Open saved lines"
              }
              className="h-10 gap-1.5 px-3 sm:h-8 sm:px-2.5"
            >
              <Bookmark
                aria-hidden="true"
                className={
                  savedLines.length > 0
                    ? "size-3.5 text-amber-700 dark:text-amber-400"
                    : "size-3.5"
                }
              />
              <span className="hidden md:inline">Saved lines</span>
              <span className="hidden sm:inline md:hidden">Saved</span>
              {savedLines.length > 0 && (
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  ({savedLines.length})
                </span>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setHistoryOpen(true);
                loadHistory();
              }}
              aria-label={
                historyItems.length > 0
                  ? `Open cached history (${historyItems.length})`
                  : "Open cached history"
              }
              className="h-10 gap-1.5 px-3 sm:h-8 sm:px-2.5"
            >
              <History aria-hidden="true" className="size-3.5" />
              <span className="hidden sm:inline">History</span>
              {historyItems.length > 0 && (
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  ({historyItems.length})
                </span>
              )}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() =>
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }
              aria-label="Toggle light or dark theme"
              title="Toggle theme"
              className="size-10 sm:size-8"
            >
              {mounted && resolvedTheme === "dark" ? (
                <Sun aria-hidden="true" className="size-4" />
              ) : (
                <Moon aria-hidden="true" className="size-4" />
              )}
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
        {!transcript ? (
          /* Clean Focused Landing / Extraction View */
          <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center py-8 sm:py-14">
            <div className="space-y-2.5 text-center">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                YouTube Verbatim Transcript Studio
              </h1>
              <p className="mx-auto max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                Extract every spoken word as delivered, without paraphrasing or
                cutting long videos. Copy in one click or practice English
                shadowing with synced playback and A-B loops.
              </p>
            </div>

            <div className="mt-7">
              <UrlInputBar
                url={urlInput}
                onUrlChange={setUrlInput}
                onSubmit={handleUrlSubmit}
                isLoading={isLoading}
                availableTracks={[]}
                activeTrackKey={null}
                onTrackChange={handleTrackChange}
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
                <span>
                  Supports standard YouTube links,{" "}
                  <span className="font-mono">youtu.be</span>,{" "}
                  <span className="font-mono">shorts/</span>, and{" "}
                  <span className="font-mono">live/</span>.
                </span>
                {whisperStatus?.available && (
                  <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 select-none sm:min-h-0">
                    <Switch
                      size="sm"
                      checked={alwaysEnglish}
                      onCheckedChange={handleToggleAlwaysEnglish}
                    />
                    <span className="inline-flex items-center gap-1 font-medium text-foreground/90">
                      <Cpu
                        aria-hidden="true"
                        className="size-3 text-muted-foreground"
                      />
                      Always English (local audio fallback)
                    </span>
                  </label>
                )}
              </div>
            </div>

            {whisperProgressCard && (
              <div className="mt-5">{whisperProgressCard}</div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="mt-5 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0"
                  />
                  <div className="space-y-0.5">
                    <p className="font-medium">Could not extract transcript</p>
                    <p className="text-xs opacity-90">{errorMessage}</p>
                  </div>
                </div>
                {whisperStatus?.available && urlInput.trim() && !whisperJob && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => handleManualWhisperTranscribe(urlInput.trim())}
                    className="h-9 shrink-0 gap-1 border-border bg-background px-3 text-foreground hover:bg-muted sm:h-7 sm:px-2"
                  >
                    <Cpu aria-hidden="true" className="size-3" />
                    Try local audio
                  </Button>
                )}
              </div>
            )}

            {/* Quick Resume from Local Cache */}
            {historyItems.length > 0 && (
              <div className="mt-10 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-medium text-muted-foreground">
                    Recent cached videos
                  </h2>
                  {historyItems.length > 4 && (
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      onClick={() => setHistoryOpen(true)}
                      className="h-9 text-xs sm:h-6"
                    >
                      View all ({historyItems.length})
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {historyItems.slice(0, 4).map((item) => {
                    const isManual = item.source_type === "manual";
                    const isWhisper = item.source_type === "whisper_ai";
                    return (
                      <button
                        key={`${item.video_id}-${item.language}-${item.source_type}`}
                        type="button"
                        onClick={() => handleSelectHistory(item)}
                        className="flex min-h-14 items-center gap-3 rounded-xl border border-border/80 bg-card p-2.5 text-left transition-colors hover:border-foreground/25 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {item.thumbnail_url && (
                          <div className="relative aspect-video w-16 shrink-0 overflow-hidden rounded-md bg-muted">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.thumbnail_url}
                              alt={item.title}
                              width={160}
                              height={90}
                              className="size-full object-cover"
                            />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="line-clamp-1 text-xs font-medium text-foreground">
                            {item.title}
                          </p>
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            {isManual ? (
                              <ShieldCheck
                                aria-hidden="true"
                                className="size-3 shrink-0 text-foreground/75"
                              />
                            ) : isWhisper ? (
                              <Cpu
                                aria-hidden="true"
                                className="size-3 shrink-0 text-foreground/75"
                              />
                            ) : (
                              <Captions
                                aria-hidden="true"
                                className="size-3 shrink-0 text-muted-foreground"
                              />
                            )}
                            <span className="truncate">{item.channel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex shrink-0 items-center gap-0.5 font-mono tabular-nums">
                              <Clock aria-hidden="true" className="size-2.5" />
                              {formatDuration(item.duration_seconds)}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <TopicPacks
              onSelectVideo={handleSelectStarterVideo}
              isLoading={isLoading}
            />
          </div>
        ) : (
          /* Active Transcript & Shadowing Studio View */
          <>
            {!(mode === "studio" && layoutConfig.zenTop) ? (
              <>
                <UrlInputBar
                  url={urlInput}
                  onUrlChange={setUrlInput}
                  onSubmit={handleUrlSubmit}
                  isLoading={isLoading}
                  availableTracks={transcript.available_tracks}
                  activeTrackKey={activeTrackKey}
                  onTrackChange={handleTrackChange}
                  compact
                />

                {whisperProgressCard}

                {isViewingNonEnglish &&
                  !whisperJob &&
                  whisperStatus?.available && (
                    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs">
                      <div className="flex items-center gap-2 text-amber-950 dark:text-amber-200">
                        <AlertCircle
                          aria-hidden="true"
                          className="size-4 shrink-0 text-amber-700 dark:text-amber-400"
                        />
                        <span>
                          Showing <strong>{transcript.language_name}</strong>{" "}
                          because YouTube does not provide English captions for
                          this video.
                        </span>
                      </div>
                      {cachedWhisperTrack ? (
                        <Button
                          type="button"
                          size="xs"
                          onClick={() =>
                            handleTrackChange({
                              code: cachedWhisperTrack.code,
                              is_generated: true,
                              source_type: "whisper_ai",
                            })
                          }
                          className="h-9 gap-1.5 px-3 sm:h-7 sm:px-2.5"
                        >
                          <Cpu aria-hidden="true" className="size-3" />
                          Switch to English (local audio)
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="xs"
                          onClick={() => handleManualWhisperTranscribe()}
                          className="h-9 gap-1.5 px-3 sm:h-7 sm:px-2.5"
                        >
                          <Cpu aria-hidden="true" className="size-3" />
                          Transcribe English (local{" "}
                          {whisperStatus.device === "cuda" ? "GPU" : "CPU"})
                        </Button>
                      )}
                    </div>
                  )}

                {/* Mobile Mode Switcher */}
                <div className="sm:hidden">
                  <Tabs
                    value={mode}
                    onValueChange={(val) => {
                      if (val === "studio" || val === "reader") {
                        setMode(val);
                      }
                    }}
                  >
                    <TabsList className="grid h-11 w-full grid-cols-2">
                      <TabsTrigger value="studio" className="gap-1.5 text-xs">
                        <Columns2 aria-hidden="true" className="size-3.5" />
                        Shadowing studio
                      </TabsTrigger>
                      <TabsTrigger value="reader" className="gap-1.5 text-xs">
                        <BookOpen aria-hidden="true" className="size-3.5" />
                        Reader / Copy
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
                  >
                    <AlertCircle aria-hidden="true" className="size-4 shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <VideoMetaCard
                  transcript={transcript}
                  isRefreshing={isRefreshing}
                  onRefresh={handleRefresh}
                  whisperAvailable={Boolean(whisperStatus?.available)}
                  isWhisperRunning={Boolean(whisperJob)}
                  onTranscribeWhisper={() => handleManualWhisperTranscribe()}
                />

                <ExportToolbar
                  key={`${transcript.video_id}-${transcript.language}-${transcript.source_type}`}
                  transcript={transcript}
                  options={exportOptions}
                  onOptionsChange={setExportOptions}
                  loopRange={loopRange}
                />
              </>
            ) : (
              /* Compact Zen Strip when top cards are hidden */
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/35 px-3 py-1.5 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <Badge variant="secondary" className="shrink-0 text-[10px]">
                    {transcript.language_name}
                  </Badge>
                  <span className="truncate font-medium text-foreground">
                    {transcript.title}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    handleLayoutChange({ ...layoutConfig, zenTop: false })
                  }
                  className="h-9 shrink-0 gap-1 px-2.5 text-xs text-muted-foreground hover:text-foreground sm:h-7 sm:px-2"
                >
                  <Minimize2 aria-hidden="true" className="size-3" />
                  Show top cards
                </Button>
              </div>
            )}

            {mode === "studio" ? (
              <div className={studioLayoutClasses.container}>
                {/* Child 1 (stable index 0): YouTube Shadowing Player - NEVER unmounts on layout change! */}
                <div
                  ref={playerWrapRef}
                  className={studioLayoutClasses.playerWrap}
                >
                  <ShadowingPlayer
                    ref={playerRef}
                    videoId={transcript.video_id}
                    durationSeconds={transcript.duration_seconds}
                    segments={transcript.segments}
                    loopRange={loopRange}
                    onClearLoop={handleClearLoop}
                    onActiveSegmentChange={setActiveSegmentIndex}
                    variant={studioLayoutClasses.playerVariant}
                  />
                  {studioLayoutClasses.showShortcutsHint && (
                    <div className="hidden flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground lg:flex">
                      <span>
                        Shortcuts:{" "}
                        <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">
                          Space
                        </kbd>{" "}
                        Play/Pause ·{" "}
                        <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">
                          [
                        </kbd>{" "}
                        <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">
                          ]
                        </kbd>{" "}
                        ±3s ·{" "}
                        <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">
                          /
                        </kbd>{" "}
                        Search
                      </span>
                      <span>Click any line to jump</span>
                    </div>
                  )}
                </div>

                {/* Child 2: Transcript or Teleprompter Spotlight */}
                <div className={studioLayoutClasses.transcriptWrap}>
                  {layoutConfig.preset === "teleprompter" ? (
                    <TeleprompterViewer
                      segments={transcript.segments}
                      options={exportOptions}
                      activeSegmentIndex={activeSegmentIndex}
                      loopRange={loopRange}
                      fontSize={layoutConfig.fontSize}
                      heightClass={studioLayoutClasses.viewerHeight}
                      videoId={transcript.video_id}
                      savedLineIds={savedLineIds}
                      onSeek={handleSeek}
                      onSetLoopA={handleSetLoopA}
                      onSetLoopB={handleSetLoopB}
                      onLoopSingleLine={handleLoopSingleLine}
                      onToggleSaveLine={handleToggleSaveLine}
                    />
                  ) : (
                    <TranscriptViewer
                      segments={transcript.segments}
                      options={exportOptions}
                      activeSegmentIndex={activeSegmentIndex}
                      loopRange={loopRange}
                      fontSize={layoutConfig.fontSize}
                      heightClass={studioLayoutClasses.viewerHeight}
                      scrollAlign={studioLayoutClasses.scrollAlign}
                      videoId={transcript.video_id}
                      savedLineIds={savedLineIds}
                      onSeek={handleSeek}
                      onSetLoopA={handleSetLoopA}
                      onSetLoopB={handleSetLoopB}
                      onToggleSaveLine={handleToggleSaveLine}
                      searchInputRef={searchInputRef}
                    />
                  )}
                </div>
              </div>
            ) : (
              /* Full-width Reader / Copy Mode */
              <div className="mx-auto w-full max-w-4xl">
                <TranscriptViewer
                  segments={transcript.segments}
                  options={exportOptions}
                  activeSegmentIndex={activeSegmentIndex}
                  loopRange={loopRange}
                  fontSize={layoutConfig.fontSize}
                  videoId={transcript.video_id}
                  savedLineIds={savedLineIds}
                  onSeek={handleSeek}
                  onSetLoopA={handleSetLoopA}
                  onSetLoopB={handleSetLoopB}
                  onToggleSaveLine={handleToggleSaveLine}
                  searchInputRef={searchInputRef}
                />
              </div>
            )}
          </>
        )}
      </main>

      <HistorySidebar
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        items={historyItems}
        isLoading={historyLoading}
        error={historyError}
        onRetry={loadHistory}
        activeVideoId={transcript?.video_id ?? null}
        onSelect={handleSelectHistory}
        onDelete={handleDeleteHistory}
        historyTags={historyTags}
        onToggleTag={handleToggleHistoryTag}
        onAddCustomTag={handleAddCustomHistoryTag}
      />

      <SavedLinesDrawer
        open={savedLinesOpen}
        onOpenChange={setSavedLinesOpen}
        items={savedLines}
        activeVideoId={transcript?.video_id ?? null}
        onJumpToLine={handleJumpToSavedLine}
        onRemoveLine={handleRemoveSavedLine}
        onClearAll={handleClearAllSavedLines}
      />
    </div>
  );
}
