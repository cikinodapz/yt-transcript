"use client";

import * as React from "react";
import {
  AlertCircle,
  AudioLines,
  BookOpen,
  Clock,
  Columns2,
  History,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
} from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { UrlInputBar } from "@/components/UrlInputBar";
import { VideoMetaCard } from "@/components/VideoMetaCard";
import { ExportToolbar } from "@/components/ExportToolbar";
import {
  ShadowingPlayer,
  type ShadowingPlayerHandle,
} from "@/components/ShadowingPlayer";
import { TranscriptViewer } from "@/components/TranscriptViewer";
import { HistorySidebar } from "@/components/HistorySidebar";
import {
  ApiError,
  checkHealth,
  deleteHistoryItem,
  fetchHistory,
  fetchTranscript,
} from "@/lib/api";
import { formatDuration, trackKey } from "@/lib/format";
import type {
  ExportOptions,
  HistoryItem,
  LoopRange,
  StudioMode,
  TranscriptResponse,
} from "@/types/transcript";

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
  const [historyItems, setHistoryItems] = React.useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = React.useState(false);
  const [historyOpen, setHistoryOpen] = React.useState(false);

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
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  const loadHistory = React.useCallback(async () => {
    setHistoryLoading(true);
    try {
      const data = await fetchHistory();
      setHistoryItems(data.items ?? []);
    } catch {
      // Backend might still be starting up; ignore silently
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  // Check backend health and load history on mount
  React.useEffect(() => {
    let active = true;
    checkHealth()
      .then(() => {
        if (active) setApiStatus("online");
      })
      .catch(() => {
        if (active) setApiStatus("offline");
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

  const runExtraction = React.useCallback(
    async (
      targetUrl: string,
      opts?: {
        lang?: string;
        prefer_manual?: boolean;
        force_refresh?: boolean;
        silentToast?: boolean;
      }
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const isForce = Boolean(opts?.force_refresh);
      if (isForce) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);

      try {
        const res = await fetchTranscript(
          {
            url: targetUrl,
            ...(opts?.lang ? { lang: opts.lang } : {}),
            ...(opts?.prefer_manual !== undefined
              ? { prefer_manual: opts.prefer_manual }
              : { prefer_manual: true }),
            ...(isForce ? { force_refresh: true } : {}),
          },
          controller.signal
        );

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
            toast.success(
              res.cached ? "Loaded from local cache" : "Transcript extracted",
              {
                description: `${res.language_name} (${
                  res.source_type === "manual" ? "Manual Caption" : "Auto-Generated"
                }) · ${res.stats.word_count.toLocaleString()} words`,
              }
            );
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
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
    [loadHistory]
  );

  const handleUrlSubmit = React.useCallback(
    (submittedUrl: string) => {
      runExtraction(submittedUrl, { prefer_manual: true });
    },
    [runExtraction]
  );

  const handleTrackChange = React.useCallback(
    (track: { code: string; is_generated: boolean }) => {
      if (!transcript) return;
      const targetUrl = `https://www.youtube.com/watch?v=${transcript.video_id}`;
      runExtraction(targetUrl, {
        lang: track.code,
        prefer_manual: !track.is_generated,
      });
    },
    [transcript, runExtraction]
  );

  const handleRefresh = React.useCallback(() => {
    if (!transcript) return;
    const targetUrl = `https://www.youtube.com/watch?v=${transcript.video_id}`;
    runExtraction(targetUrl, {
      lang: transcript.language,
      prefer_manual: transcript.source_type === "manual",
      force_refresh: true,
    });
  }, [transcript, runExtraction]);

  const handleSelectHistory = React.useCallback(
    (item: HistoryItem) => {
      const targetUrl = `https://www.youtube.com/watch?v=${item.video_id}`;
      setUrlInput(targetUrl);
      runExtraction(targetUrl, {
        lang: item.language,
        prefer_manual: item.source_type === "manual",
      });
    },
    [runExtraction]
  );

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
    const isGenerated = transcript.source_type === "auto_generated";
    const exact = transcript.available_tracks.find(
      (t) => t.code === transcript.language && t.is_generated === isGenerated
    );
    if (exact) return trackKey(exact);
    const sameLang = transcript.available_tracks.find(
      (t) => t.code === transcript.language
    );
    if (sameLang) return trackKey(sameLang);
    return trackKey(transcript.available_tracks[0]);
  }, [transcript]);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {/* Sticky Minimal Studio Header */}
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setTranscript(null);
                setErrorMessage(null);
              }}
              className="flex items-center gap-2 text-left transition-opacity hover:opacity-80"
            >
              <span className="flex size-8 items-center justify-center rounded-lg bg-foreground text-background">
                <AudioLines className="size-4" />
              </span>
              <div className="leading-tight">
                <span className="block text-sm font-semibold tracking-tight">
                  Verbatim
                </span>
                <span className="hidden text-[11px] text-muted-foreground sm:block">
                  English Shadowing Studio
                </span>
              </div>
            </button>

            <Badge
              variant="outline"
              className="ml-1 hidden border-border/80 bg-muted/40 text-[10px] font-medium text-muted-foreground md:inline-flex"
            >
              Strict Verbatim · 0% Alteration
            </Badge>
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
                  <Columns2 className="size-3.5" />
                  Shadowing Studio
                </TabsTrigger>
                <TabsTrigger value="reader" className="gap-1.5 px-2.5 text-xs">
                  <BookOpen className="size-3.5" />
                  Reader / Copy Mode
                </TabsTrigger>
              </TabsList>
            </Tabs>
          )}

          {/* Right Controls: API Status + History + Theme */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Tooltip>
              <TooltipTrigger
                render={
                  <div className="hidden items-center gap-1.5 rounded-full border border-border/70 bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground md:flex" />
                }
              >
                <span
                  className={[
                    "size-1.5 rounded-full",
                    apiStatus === "online"
                      ? "bg-emerald-500"
                      : apiStatus === "offline"
                        ? "bg-amber-500"
                        : "bg-muted-foreground/50",
                  ].join(" ")}
                />
                <span>
                  {apiStatus === "online"
                    ? "API Ready"
                    : apiStatus === "offline"
                      ? "API Offline"
                      : "Checking…"}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {apiStatus === "online"
                  ? "FastAPI backend connected via /api proxy"
                  : "FastAPI backend unreachable on port 8000"}
              </TooltipContent>
            </Tooltip>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setHistoryOpen(true);
                loadHistory();
              }}
              className="gap-1.5"
            >
              <History className="size-3.5" />
              <span className="hidden sm:inline">History</span>
              {historyItems.length > 0 && (
                <Badge
                  variant="secondary"
                  className="h-4 min-w-4 px-1 font-mono text-[10px] tabular-nums"
                >
                  {historyItems.length}
                </Badge>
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
            >
              {mounted && resolvedTheme === "dark" ? (
                <Sun className="size-4" />
              ) : (
                <Moon className="size-4" />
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
                Extract every spoken word exactly as delivered — zero
                paraphrasing, zero truncation. Copy in 1 click or practice
                English shadowing with synchronized playback and A–B loops.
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
              <p className="mt-2.5 text-center text-xs text-muted-foreground">
                Supports standard YouTube links,{" "}
                <span className="font-mono">youtu.be</span>,{" "}
                <span className="font-mono">shorts/</span>, and{" "}
                <span className="font-mono">live/</span> — prioritizes Manual
                Captions over Auto-Generated.
              </p>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <div className="space-y-0.5">
                  <p className="font-medium">Could not extract transcript</p>
                  <p className="text-xs opacity-90">{errorMessage}</p>
                </div>
              </div>
            )}

            {/* Quick Resume from Local Cache */}
            {historyItems.length > 0 && (
              <div className="mt-10 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    Recent Cached Videos
                  </h2>
                  {historyItems.length > 4 && (
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      onClick={() => setHistoryOpen(true)}
                      className="text-xs"
                    >
                      View all ({historyItems.length})
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {historyItems.slice(0, 4).map((item) => {
                    const isManual = item.source_type === "manual";
                    return (
                      <button
                        key={`${item.video_id}-${item.language}`}
                        type="button"
                        onClick={() => handleSelectHistory(item)}
                        className="flex items-center gap-3 rounded-xl border border-border/80 bg-card p-2.5 text-left transition-colors hover:border-foreground/25 hover:bg-muted/40"
                      >
                        {item.thumbnail_url && (
                          <div className="relative aspect-video w-16 shrink-0 overflow-hidden rounded-md bg-muted">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.thumbnail_url}
                              alt={item.title}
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
                              <ShieldCheck className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Sparkles className="size-3 shrink-0 text-amber-600 dark:text-amber-400" />
                            )}
                            <span className="truncate">{item.channel}</span>
                            <span>·</span>
                            <span className="inline-flex shrink-0 items-center gap-0.5 font-mono tabular-nums">
                              <Clock className="size-2.5" />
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

            {/* Studio Spec Strip */}
            <div className="mt-12 grid grid-cols-1 gap-2.5 border-t border-border/70 pt-6 text-xs text-muted-foreground sm:grid-cols-3">
              <div className="rounded-lg border border-border/60 bg-card/60 p-3">
                <p className="font-medium text-foreground">Strict Verbatim</p>
                <p className="mt-0.5 leading-relaxed">
                  Zero LLM rewriting. Output matches the speaker word-for-word.
                </p>
              </div>
              <div className="rounded-lg border border-border/60 bg-card/60 p-3">
                <p className="font-medium text-foreground">Unlimited Length</p>
                <p className="mt-0.5 leading-relaxed">
                  Handles 1–4 hour podcasts smoothly with M:SS &amp; H:MM:SS
                  timestamps.
                </p>
              </div>
              <div className="rounded-lg border border-border/60 bg-card/60 p-3">
                <p className="font-medium text-foreground">Shadowing Ready</p>
                <p className="mt-0.5 leading-relaxed">
                  Click-to-seek, 0.75x–1.25x speed presets, A–B sentence loops.
                </p>
              </div>
            </div>
          </div>
        ) : (
          /* Active Transcript & Shadowing Studio View */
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
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="studio" className="gap-1.5 text-xs">
                    <Columns2 className="size-3.5" />
                    Shadowing Studio
                  </TabsTrigger>
                  <TabsTrigger value="reader" className="gap-1.5 text-xs">
                    <BookOpen className="size-3.5" />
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
                <AlertCircle className="size-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <VideoMetaCard
              transcript={transcript}
              isRefreshing={isRefreshing}
              onRefresh={handleRefresh}
            />

            <ExportToolbar
              key={`${transcript.video_id}-${transcript.language}-${transcript.source_type}`}
              transcript={transcript}
              options={exportOptions}
              onOptionsChange={setExportOptions}
              loopRange={loopRange}
            />

            {mode === "studio" ? (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(360px,42%)_1fr] lg:items-start">
                {/* Left Column: Sticky YouTube Shadowing Player */}
                <div className="space-y-2.5 lg:sticky lg:top-[72px]">
                  <ShadowingPlayer
                    ref={playerRef}
                    videoId={transcript.video_id}
                    durationSeconds={transcript.duration_seconds}
                    segments={transcript.segments}
                    loopRange={loopRange}
                    onClearLoop={handleClearLoop}
                    onActiveSegmentChange={setActiveSegmentIndex}
                  />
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
                </div>

                {/* Right Column: Verbatim Synchronized Transcript */}
                <TranscriptViewer
                  segments={transcript.segments}
                  options={exportOptions}
                  activeSegmentIndex={activeSegmentIndex}
                  loopRange={loopRange}
                  onSeek={handleSeek}
                  onSetLoopA={handleSetLoopA}
                  onSetLoopB={handleSetLoopB}
                  searchInputRef={searchInputRef}
                />
              </div>
            ) : (
              /* Full-width Reader / Copy Mode */
              <div className="mx-auto w-full max-w-4xl">
                <TranscriptViewer
                  segments={transcript.segments}
                  options={exportOptions}
                  activeSegmentIndex={activeSegmentIndex}
                  loopRange={loopRange}
                  onSeek={handleSeek}
                  onSetLoopA={handleSetLoopA}
                  onSetLoopB={handleSetLoopB}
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
        activeVideoId={transcript?.video_id ?? null}
        onSelect={handleSelectHistory}
        onDelete={handleDeleteHistory}
      />
    </div>
  );
}
