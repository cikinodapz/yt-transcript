"use client";

import * as React from "react";
import {
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  SkipBack,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { LoopRange, TranscriptSegment } from "@/types/transcript";
import { findActiveSegmentIndex, formatDuration } from "@/lib/format";

// Minimal YouTube IFrame Player API type declarations
interface YTPlayerInstance {
  loadVideoById(videoId: string): void;
  cueVideoById(videoId: string): void;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  playVideo(): void;
  pauseVideo(): void;
  setPlaybackRate(suggestedRate: number): void;
  getPlaybackRate(): number;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    config: {
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: {
          data: number;
          target: YTPlayerInstance;
        }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeAPI(): Promise<YTNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Browser only"));
  }
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (prevCallback) prevCallback();
      if (window.YT) resolve(window.YT);
    };
    if (!existing) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      tag.async = true;
      document.head.appendChild(tag);
    }
  });

  return ytApiPromise;
}

export interface ShadowingPlayerHandle {
  seekTo: (seconds: number, autoPlay?: boolean) => void;
  togglePlay: () => void;
  nudge: (deltaSeconds: number) => void;
}

interface ShadowingPlayerProps {
  videoId: string;
  durationSeconds: number;
  segments: TranscriptSegment[];
  loopRange: LoopRange;
  onClearLoop: () => void;
  onActiveSegmentChange: (index: number) => void;
  variant?: "default" | "theater" | "mini";
}

const SPEED_PRESETS = [0.75, 0.85, 1.0, 1.15, 1.25] as const;

export const ShadowingPlayer = React.forwardRef<
  ShadowingPlayerHandle,
  ShadowingPlayerProps
>(function ShadowingPlayer(
  {
    videoId,
    durationSeconds,
    segments,
    loopRange,
    onClearLoop,
    onActiveSegmentChange,
    variant = "default",
  },
  ref
) {
  const [miniVideoCollapsed, setMiniVideoCollapsed] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const playerRef = React.useRef<YTPlayerInstance | null>(null);
  const isReadyRef = React.useRef(false);
  const currentVideoIdRef = React.useRef(videoId);
  const lastActiveIdxRef = React.useRef<number>(-1);
  const segmentsRef = React.useRef(segments);
  const loopRangeRef = React.useRef(loopRange);
  const onActiveChangeRef = React.useRef(onActiveSegmentChange);

  const [isReady, setIsReady] = React.useState(false);
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [playbackRate, setPlaybackRate] = React.useState<number>(1.0);
  const playbackRateRef = React.useRef<number>(1.0);
  const [timeState, setTimeState] = React.useState<{
    videoId: string;
    seconds: number;
  }>({ videoId, seconds: 0 });
  const displayTime = timeState.videoId === videoId ? timeState.seconds : 0;

  // Keep refs synced without recreating the YT player
  segmentsRef.current = segments;
  loopRangeRef.current = loopRange;
  onActiveChangeRef.current = onActiveSegmentChange;
  playbackRateRef.current = playbackRate;

  // Compute normalized A-B loop bounds
  const normalizedLoop = React.useMemo(() => {
    if (
      loopRange.startIndex === null &&
      loopRange.endIndex === null
    ) {
      return null;
    }
    const aIdx = loopRange.startIndex;
    const bIdx = loopRange.endIndex;
    if (aIdx !== null && bIdx !== null) {
      const startIdx = Math.min(aIdx, bIdx);
      const endIdx = Math.max(aIdx, bIdx);
      const startSeg = segments[startIdx];
      const endSeg = segments[endIdx];
      if (!startSeg || !endSeg) return null;
      const nextSeg = segments[endIdx + 1];
      const endSec = nextSeg
        ? Math.max(nextSeg.start, endSeg.start + 0.4)
        : endSeg.start + Math.max(endSeg.duration, 1.2);
      return {
        complete: true as const,
        startIdx,
        endIdx,
        startSec: startSeg.start,
        endSec,
        startTs: startSeg.timestamp,
        endTs: endSeg.timestamp,
      };
    }
    const onlyIdx = aIdx ?? bIdx ?? 0;
    const onlySeg = segments[onlyIdx];
    if (!onlySeg) return null;
    return {
      complete: false as const,
      startIdx: aIdx,
      endIdx: bIdx,
      labelTs: onlySeg.timestamp,
    };
  }, [loopRange, segments]);

  const normalizedLoopRef = React.useRef(normalizedLoop);
  normalizedLoopRef.current = normalizedLoop;

  // Initialize YouTube IFrame Player once per mount
  React.useEffect(() => {
    let cancelled = false;
    const hostEl = containerRef.current;
    if (!hostEl) return;

    // Create dedicated mount node inside container so YT can replace it with an iframe
    hostEl.innerHTML = "";
    const mountDiv = document.createElement("div");
    mountDiv.className = "size-full";
    hostEl.appendChild(mountDiv);

    loadYouTubeIframeAPI()
      .then((YT) => {
        if (cancelled) return;
        const player = new YT.Player(mountDiv, {
          videoId: currentVideoIdRef.current,
          playerVars: {
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            enablejsapi: 1,
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              playerRef.current = e.target;
              isReadyRef.current = true;
              setIsReady(true);
            },
            onStateChange: (e) => {
              if (cancelled) return;
              const playing = e.data === YT.PlayerState.PLAYING;
              setIsPlaying(playing);
              try {
                const t = e.target.getCurrentTime();
                if (Number.isFinite(t)) {
                  setTimeState({
                    videoId: currentVideoIdRef.current,
                    seconds: t,
                  });
                  const idx = findActiveSegmentIndex(segmentsRef.current, t);
                  if (idx !== lastActiveIdxRef.current) {
                    lastActiveIdxRef.current = idx;
                    onActiveChangeRef.current(idx);
                  }
                }
              } catch {
                // Ignore transient player errors
              }
            },
          },
        });
        playerRef.current = player;
      })
      .catch(() => {
        // Offline or blocked YouTube script
      });

    return () => {
      cancelled = true;
      isReadyRef.current = false;
      setIsReady(false);
      setIsPlaying(false);
      try {
        playerRef.current?.destroy();
      } catch {
        // Ignore teardown errors
      }
      playerRef.current = null;
    };
  }, []);

  // Switch video cleanly ONLY when videoId actually changes (never on speed change!)
  React.useEffect(() => {
    if (currentVideoIdRef.current === videoId) return;
    currentVideoIdRef.current = videoId;
    lastActiveIdxRef.current = -1;
    if (isReadyRef.current && playerRef.current) {
      try {
        playerRef.current.cueVideoById(videoId);
        playerRef.current.setPlaybackRate(playbackRateRef.current);
      } catch {
        // Ignore if player not ready
      }
    }
  }, [videoId]);

  // 150ms polling ONLY while playing (zero overhead when paused!)
  React.useEffect(() => {
    if (!isPlaying) return;

    const timer = window.setInterval(() => {
      const player = playerRef.current;
      if (!player || !isReadyRef.current) return;
      let t = 0;
      try {
        t = player.getCurrentTime();
      } catch {
        return;
      }
      if (!Number.isFinite(t)) return;

      // Enforce A-B Loop seamlessly
      const loop = normalizedLoopRef.current;
      if (loop && loop.complete && t >= loop.endSec - 0.08) {
        try {
          player.seekTo(loop.startSec, true);
          t = loop.startSec;
        } catch {
          // Ignore
        }
      }

      setTimeState({ videoId: currentVideoIdRef.current, seconds: t });

      // Only trigger parent state update when active segment index actually changes
      const idx = findActiveSegmentIndex(segmentsRef.current, t);
      if (idx !== lastActiveIdxRef.current) {
        lastActiveIdxRef.current = idx;
        onActiveChangeRef.current(idx);
      }
    }, 150);

    return () => window.clearInterval(timer);
  }, [isPlaying]);

  const seekTo = React.useCallback((seconds: number, autoPlay = true) => {
    const player = playerRef.current;
    const clamped = Math.max(0, seconds);
    setTimeState({ videoId: currentVideoIdRef.current, seconds: clamped });
    const idx = findActiveSegmentIndex(segmentsRef.current, clamped);
    if (idx !== lastActiveIdxRef.current) {
      lastActiveIdxRef.current = idx;
      onActiveChangeRef.current(idx);
    }
    if (!player || !isReadyRef.current) return;
    try {
      player.seekTo(clamped, true);
      if (autoPlay) {
        player.playVideo();
      }
    } catch {
      // Ignore
    }
  }, []);

  const togglePlay = React.useCallback(() => {
    const player = playerRef.current;
    if (!player || !isReadyRef.current) return;
    try {
      if (isPlaying) {
        player.pauseVideo();
      } else {
        player.playVideo();
      }
    } catch {
      // Ignore
    }
  }, [isPlaying]);

  const nudge = React.useCallback(
    (deltaSeconds: number) => {
      const player = playerRef.current;
      if (!player || !isReadyRef.current) return;
      try {
        const now = player.getCurrentTime();
        seekTo(Math.max(0, now + deltaSeconds), isPlaying);
      } catch {
        // Ignore
      }
    },
    [isPlaying, seekTo]
  );

  React.useImperativeHandle(
    ref,
    () => ({
      seekTo,
      togglePlay,
      nudge,
    }),
    [seekTo, togglePlay, nudge]
  );

  const handleSpeedSelect = (rate: number) => {
    setPlaybackRate(rate);
    if (playerRef.current && isReadyRef.current) {
      try {
        playerRef.current.setPlaybackRate(rate);
      } catch {
        // Ignore
      }
    }
  };

  const isMini = variant === "mini";
  const isTheater = variant === "theater";
  const hideVideoFrame = isMini && miniVideoCollapsed;

  return (
    <Card
      className={[
        "gap-0 overflow-hidden border border-border/80 bg-card py-0 ring-0",
        isMini ? "shadow-xl ring-1 ring-border/70" : "shadow-none",
      ].join(" ")}
    >
      {/* Mini-Float Header Bar (collapse video to audio-only bar without unmounting iframe!) */}
      {isMini && (
        <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/50 px-2.5 py-1.5 text-[11px]">
          <span className="font-medium text-foreground/90">Mini player</span>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
              {formatDuration(displayTime)} / {formatDuration(durationSeconds)}
            </span>
            <button
              type="button"
              onClick={() => setMiniVideoCollapsed((prev) => !prev)}
              className="inline-flex min-h-8 items-center gap-0.5 rounded px-2 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-6 sm:px-1.5"
              title={hideVideoFrame ? "Show video" : "Audio-only compact bar"}
            >
              {hideVideoFrame ? (
                <>
                  <ChevronUp aria-hidden="true" className="size-3" />
                  Video
                </>
              ) : (
                <>
                  <ChevronDown aria-hidden="true" className="size-3" />
                  Hide
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* 16:9 YouTube IFrame Embed (kept mounted even when collapsed so playback never stops!) */}
      <div
        className={[
          "relative w-full bg-black transition-[height] duration-200",
          hideVideoFrame
            ? "h-0 overflow-hidden"
            : isTheater
              ? "flex justify-center"
              : "aspect-video",
        ].join(" ")}
      >
        <div
          ref={containerRef}
          className={
            isTheater && !hideVideoFrame
              ? "aspect-video max-h-[40vh] w-full [&>iframe]:size-full"
              : "size-full [&>iframe]:size-full"
          }
        />
        {!isReady && !hideVideoFrame && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-neutral-950/70 text-xs text-neutral-300">
            Loading YouTube player...
          </div>
        )}
      </div>

      {/* Shadowing Controls Bar */}
      <div className={isMini ? "space-y-2 p-2.5" : isTheater ? "space-y-2.5 px-3.5 py-2.5" : "space-y-3 p-3.5"}>
        {/* Transport + Time + (in Theater mode, Speed inline!) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size={isMini ? "xs" : "sm"}
              onClick={() => nudge(-3)}
              disabled={!isReady}
              title="Back 3 seconds ([)"
              className={
                isMini
                  ? "h-9 gap-1 px-2.5 font-mono text-xs sm:h-7 sm:px-2"
                  : "h-10 gap-1 px-2.5 font-mono text-xs sm:h-8 sm:px-2"
              }
            >
              <RotateCcw aria-hidden="true" className="size-3" />
              -3s
            </Button>

            <Button
              type="button"
              size={isMini ? "xs" : "sm"}
              onClick={togglePlay}
              disabled={!isReady}
              title="Play / Pause (Space)"
              className={
                isMini
                  ? "h-9 min-w-[74px] gap-1 sm:h-7 sm:min-w-[68px]"
                  : "h-10 min-w-[88px] gap-1.5 sm:h-8 sm:min-w-[84px]"
              }
            >
              {isPlaying ? (
                <>
                  <Pause aria-hidden="true" className="size-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play aria-hidden="true" className="size-3.5" />
                  <span>Play</span>
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              size={isMini ? "xs" : "sm"}
              onClick={() => nudge(3)}
              disabled={!isReady}
              title="Forward 3 seconds (])"
              className={
                isMini
                  ? "h-9 gap-1 px-2.5 font-mono text-xs sm:h-7 sm:px-2"
                  : "h-10 gap-1 px-2.5 font-mono text-xs sm:h-8 sm:px-2"
              }
            >
              +3s
              <RotateCw aria-hidden="true" className="size-3" />
            </Button>
          </div>

          {isTheater && (
            <div className="flex flex-wrap items-center gap-1">
              {SPEED_PRESETS.map((rate) => {
                const active = playbackRate === rate;
                return (
                  <Button
                    key={rate}
                    type="button"
                    size="xs"
                    variant={active ? "default" : "outline"}
                    onClick={() => handleSpeedSelect(rate)}
                    className="h-9 min-w-[44px] font-mono text-[11px] tabular-nums sm:h-7 sm:min-w-[40px]"
                  >
                    {rate === 1 ? "1.0" : String(rate)}x
                  </Button>
                );
              })}
            </div>
          )}

          {!isMini && (
            <div className="font-mono text-xs text-muted-foreground tabular-nums">
              <span className="font-semibold text-foreground">
                {formatDuration(displayTime)}
              </span>
              <span className="mx-1">/</span>
              <span>{formatDuration(durationSeconds)}</span>
            </div>
          )}
        </div>

        {/* Speed Presets (Default & Mini variants) */}
        {!isTheater && (
          <div
            className={
              isMini
                ? "flex items-center justify-between gap-1"
                : "flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5"
            }
          >
            {!isMini && (
              <span className="text-xs font-medium text-muted-foreground">
                Speed
              </span>
            )}
            <div
              className={
                isMini
                  ? "grid w-full grid-cols-5 gap-1"
                  : "flex flex-wrap items-center gap-1"
              }
            >
              {SPEED_PRESETS.map((rate) => {
                const active = playbackRate === rate;
                return (
                  <Button
                    key={rate}
                    type="button"
                    size="xs"
                    variant={active ? "default" : "outline"}
                    onClick={() => handleSpeedSelect(rate)}
                    className={
                      isMini
                        ? "h-8 px-1 font-mono text-[10px] tabular-nums sm:h-6"
                        : "h-9 min-w-[46px] font-mono text-[11px] tabular-nums sm:h-7 sm:min-w-[44px]"
                    }
                  >
                    {rate === 1 ? "1.0" : String(rate)}x
                  </Button>
                );
              })}
            </div>
          </div>
        )}

        {/* A-B Loop Status Bar (compact in Mini mode: show only when active) */}
        {(!isMini || normalizedLoop) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/40 px-2.5 py-1.5 text-xs">
            {normalizedLoop && normalizedLoop.complete ? (
              <>
                <div className="flex items-center gap-1.5">
                  <Repeat
                    aria-hidden="true"
                    className="size-3.5 text-amber-700 dark:text-amber-400"
                  />
                  <span className="font-medium text-foreground">A-B</span>
                  <Badge
                    variant="outline"
                    className="border-amber-600/40 bg-amber-500/15 font-mono text-[11px] text-amber-900 tabular-nums dark:text-amber-300"
                  >
                    {normalizedLoop.startTs} – {normalizedLoop.endTs}
                  </Badge>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => seekTo(normalizedLoop.startSec, true)}
                    className="h-9 gap-1 px-2 text-xs sm:h-7"
                    title="Jump to A and play"
                  >
                    <SkipBack aria-hidden="true" className="size-3" />
                    {!isMini && "Jump A"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={onClearLoop}
                    className="h-9 gap-1 px-2 text-xs text-muted-foreground hover:text-destructive sm:h-7"
                    title="Clear A-B loop"
                  >
                    <X aria-hidden="true" className="size-3" />
                    {!isMini && "Clear"}
                  </Button>
                </div>
              </>
            ) : normalizedLoop ? (
              <>
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <Repeat
                    aria-hidden="true"
                    className="size-3.5 text-amber-700 dark:text-amber-400"
                  />
                  <span>
                    {normalizedLoop.startIdx !== null
                      ? `Loop A at ${normalizedLoop.labelTs}. Pick B.`
                      : `Loop B at ${normalizedLoop.labelTs}. Pick A.`}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={onClearLoop}
                  className="h-9 text-xs text-muted-foreground hover:text-destructive sm:h-7"
                >
                  <X aria-hidden="true" className="size-3" />
                  Clear
                </Button>
              </>
            ) : (
              <div className="flex items-center gap-1.5 text-muted-foreground">
                <Repeat aria-hidden="true" className="size-3.5" />
                <span>
                  Click <strong className="font-semibold text-foreground">A</strong>{" "}
                  &amp; <strong className="font-semibold text-foreground">B</strong>{" "}
                  on any transcript line to auto-loop a sentence.
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
});
