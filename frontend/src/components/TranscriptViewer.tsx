"use client";

import * as React from "react";
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import type {
  ExportOptions,
  LoopRange,
  TranscriptFontSize,
  TranscriptSegment,
} from "@/types/transcript";
import {
  copyToClipboard,
  DEFAULT_OPENING_HEADER,
  getDisplaySegments,
  type DisplaySegment,
} from "@/lib/format";
import { makeSavedLineId } from "@/lib/practiceStorage";

interface TranscriptViewerProps {
  segments: TranscriptSegment[];
  options: ExportOptions;
  activeSegmentIndex: number;
  loopRange: LoopRange;
  fontSize?: TranscriptFontSize;
  heightClass?: string;
  scrollAlign?: "top" | "upper";
  videoId?: string;
  savedLineIds?: ReadonlySet<string>;
  onSeek: (startSeconds: number, segmentIndex: number) => void;
  onSetLoopA: (segmentIndex: number) => void;
  onSetLoopB: (segmentIndex: number) => void;
  onToggleSaveLine?: (segment: TranscriptSegment) => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

const ROW_FONT_CLASS: Record<TranscriptFontSize, string> = {
  sm: "text-[14px] leading-[1.6]",
  md: "text-[15px] leading-[1.65]",
  lg: "text-[17px] leading-[1.7]",
  xl: "text-[20px] leading-[1.75]",
};

const CLEAN_FONT_CLASS: Record<TranscriptFontSize, string> = {
  sm: "text-[14.5px] leading-[1.75]",
  md: "text-[16px] leading-[1.85]",
  lg: "text-[18px] leading-[1.9]",
  xl: "text-[21px] leading-[1.95]",
};

/**
 * Highlights exact case-insensitive matches WITHOUT changing a single character
 * of the verbatim transcript text.
 */
function renderHighlightedText(text: string, query: string): React.ReactNode {
  if (!query) return text;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = text.split(regex);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <mark
        key={i}
        className="rounded-xs bg-amber-300/80 px-0.5 text-foreground dark:bg-amber-500/40"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

interface TranscriptRowProps {
  row: DisplaySegment;
  isActive: boolean;
  isLoopStart: boolean;
  isLoopEnd: boolean;
  isInLoop: boolean;
  isSaved: boolean;
  isCurrentMatch: boolean;
  searchQuery: string;
  fontSizeClass: string;
  onSeek: (startSeconds: number, segmentIndex: number) => void;
  onSetLoopA: (segmentIndex: number) => void;
  onSetLoopB: (segmentIndex: number) => void;
  onToggleSaveLine?: (segment: TranscriptSegment) => void;
  onCopyLine: (timestamp: string, text: string) => void;
}

const TranscriptRow = React.memo(function TranscriptRow({
  row,
  isActive,
  isLoopStart,
  isLoopEnd,
  isInLoop,
  isSaved,
  isCurrentMatch,
  searchQuery,
  fontSizeClass,
  onSeek,
  onSetLoopA,
  onSetLoopB,
  onToggleSaveLine,
  onCopyLine,
}: TranscriptRowProps) {
  const { index, segment, displayText } = row;

  return (
    <div
      data-segment-index={index}
      data-active={isActive ? "true" : undefined}
      className={[
        "transcript-row-virtual group relative flex items-start gap-2 rounded-lg border border-transparent px-2.5 py-2 transition-colors sm:gap-3 sm:px-3",
        isActive
          ? "border-amber-500/35 bg-amber-500/10 shadow-[inset_3px_0_0_0_var(--color-amber-600)] dark:bg-amber-500/15"
          : isInLoop
            ? "bg-amber-500/[0.05] hover:bg-amber-500/[0.1] dark:bg-amber-500/10"
            : "hover:bg-muted/65",
        isCurrentMatch ? "ring-2 ring-amber-600/75" : "",
      ].join(" ")}
    >
      {/* Native Seek Button covering Timestamp + Verbatim Line */}
      <button
        type="button"
        onClick={() => onSeek(segment.start, index)}
        title={`Jump to ${segment.timestamp}`}
        className="flex min-w-0 flex-1 items-start gap-2.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-3"
      >
        <span
          className={[
            "mt-0.5 w-[52px] shrink-0 font-mono text-xs font-medium tabular-nums transition-colors sm:w-[60px]",
            isActive
              ? "text-amber-800 dark:text-amber-300"
              : "text-muted-foreground group-hover:text-foreground",
          ].join(" ")}
        >
          {segment.timestamp}
        </span>

        <span
          className={[
            "min-w-0 flex-1 tracking-[-0.005em] break-words select-text",
            fontSizeClass,
            isActive
              ? "font-medium text-foreground"
              : "text-foreground/90",
          ].join(" ")}
        >
          {renderHighlightedText(displayText, searchQuery)}
        </span>
      </button>

      {/* Inline Loop A / B + Save + Single-Line Copy Controls (always visible on mobile/touch) */}
      <div
        className={[
          "flex shrink-0 items-center gap-1 transition-opacity",
          isLoopStart || isLoopEnd || isActive || isSaved
            ? "opacity-100"
            : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100",
        ].join(" ")}
      >
        <button
          type="button"
          onClick={() => onSetLoopA(index)}
          title="Set Loop Start (A)"
          aria-label={`Set loop start A at ${segment.timestamp}`}
          aria-pressed={isLoopStart}
          className={[
            "inline-flex h-9 min-w-9 items-center justify-center rounded px-1.5 font-mono text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-6 sm:min-w-6",
            isLoopStart
              ? "bg-amber-700 text-white hover:bg-amber-800 dark:bg-amber-400 dark:text-neutral-950 dark:hover:bg-amber-300"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          ].join(" ")}
        >
          A
        </button>
        <button
          type="button"
          onClick={() => onSetLoopB(index)}
          title="Set Loop End (B)"
          aria-label={`Set loop end B at ${segment.timestamp}`}
          aria-pressed={isLoopEnd}
          className={[
            "inline-flex h-9 min-w-9 items-center justify-center rounded px-1.5 font-mono text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-6 sm:min-w-6",
            isLoopEnd
              ? "bg-amber-700 text-white hover:bg-amber-800 dark:bg-amber-400 dark:text-neutral-950 dark:hover:bg-amber-300"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          ].join(" ")}
        >
          B
        </button>
        {onToggleSaveLine && (
          <button
            type="button"
            onClick={() => onToggleSaveLine(segment)}
            title={isSaved ? "Remove saved line" : "Save line for practice"}
            aria-label={
              isSaved
                ? `Remove saved line at ${segment.timestamp}`
                : `Save line at ${segment.timestamp}`
            }
            aria-pressed={isSaved}
            className={[
              "inline-flex size-9 items-center justify-center rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-6",
              isSaved
                ? "bg-amber-700 text-white hover:bg-amber-800 dark:bg-amber-400 dark:text-neutral-950 dark:hover:bg-amber-300"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            ].join(" ")}
          >
            <Bookmark
              aria-hidden="true"
              className={`size-3.5 sm:size-3 ${isSaved ? "fill-current" : ""}`}
            />
          </button>
        )}
        <button
          type="button"
          onClick={() => onCopyLine(segment.timestamp, displayText)}
          title="Copy this line"
          aria-label={`Copy line at ${segment.timestamp}`}
          className="inline-flex size-9 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-6"
        >
          <Copy aria-hidden="true" className="size-3.5 sm:size-3" />
        </button>
      </div>
    </div>
  );
});

export function TranscriptViewer({
  segments,
  options,
  activeSegmentIndex,
  loopRange,
  fontSize = "md",
  heightClass = "min-h-[420px] lg:h-[calc(100vh-92px)] lg:min-h-[460px]",
  scrollAlign = "upper",
  videoId,
  savedLineIds,
  onSeek,
  onSetLoopA,
  onSetLoopB,
  onToggleSaveLine,
  searchInputRef,
}: TranscriptViewerProps) {
  const rowFontClass = ROW_FONT_CLASS[fontSize];
  const cleanFontClass = CLEAN_FONT_CLASS[fontSize];
  const [searchQuery, setSearchQuery] = React.useState("");
  const [deferredQuery, setDeferredQuery] = React.useState("");
  const [currentMatchPos, setCurrentMatchPos] = React.useState(0);
  const [autoFollow, setAutoFollow] = React.useState(true);
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  // Light debounce for search on huge multi-hour transcripts
  React.useEffect(() => {
    const t = window.setTimeout(() => {
      setDeferredQuery(searchQuery.trim());
    }, 100);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  const displayRows = React.useMemo(
    () => getDisplaySegments(segments, options.hideNonSpeechTags),
    [segments, options.hideNonSpeechTags]
  );

  // Compute matching original segment indices
  const matchingIndices = React.useMemo(() => {
    if (!deferredQuery) return [];
    const lower = deferredQuery.toLowerCase();
    const matches: number[] = [];
    for (let i = 0; i < displayRows.length; i++) {
      if (displayRows[i].displayText.toLowerCase().includes(lower)) {
        matches.push(displayRows[i].index);
      }
    }
    return matches;
  }, [displayRows, deferredQuery]);

  const currentMatchSegmentIndex =
    matchingIndices.length > 0
      ? matchingIndices[currentMatchPos % matchingIndices.length]
      : -1;

  const scrollToSegmentIndex = React.useCallback(
    (segIdx: number, behaviorOverride?: ScrollBehavior) => {
      const container = scrollContainerRef.current;
      if (!container || segIdx < 0) return;
      const el = container.querySelector<HTMLElement>(
        `[data-segment-index="${segIdx}"]`
      );
      if (!el) return;

      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();

      // Keep the active line in the upper reading sweet spot instead of halfway down:
      // - "top" (Theater): right near the top (~20px) directly beneath the video player
      // - "upper" (Split / Reader): ~18% from top (40px-96px) so 1-2 prior lines stay visible
      const topAnchor =
        scrollAlign === "top"
          ? 20
          : Math.min(96, Math.max(40, Math.round(container.clientHeight * 0.18)));

      const targetTop = Math.max(
        0,
        container.scrollTop + (elRect.top - containerRect.top) - topAnchor
      );

      const prefersReducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      const behavior: ScrollBehavior =
        behaviorOverride ?? (prefersReducedMotion ? "auto" : "smooth");

      container.scrollTo({
        top: targetTop,
        behavior,
      });
    },
    [scrollAlign]
  );

  // Auto-follow active playback segment (also re-aligns immediately on layout/height change)
  React.useEffect(() => {
    if (!autoFollow || activeSegmentIndex < 0) return;
    const rafId = window.requestAnimationFrame(() => {
      scrollToSegmentIndex(activeSegmentIndex);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeSegmentIndex, autoFollow, heightClass, scrollToSegmentIndex]);

  // Scroll to active search match when user jumps matches
  const jumpToMatch = (direction: 1 | -1) => {
    if (matchingIndices.length === 0) return;
    const nextPos =
      (currentMatchPos + direction + matchingIndices.length) %
      matchingIndices.length;
    setCurrentMatchPos(nextPos);
    scrollToSegmentIndex(matchingIndices[nextPos]);
  };

  const handleCopyLine = React.useCallback(
    async (timestamp: string, text: string) => {
      const content = options.includeTimestamps ? `${timestamp} ${text}` : text;
      const ok = await copyToClipboard(content);
      if (ok) {
        toast.success(`Copied line ${timestamp}`);
      } else {
        toast.error("Failed to copy line.");
      }
    },
    [options.includeTimestamps]
  );

  // Normalized loop range bounds
  const loopBounds = React.useMemo(() => {
    if (loopRange.startIndex !== null && loopRange.endIndex !== null) {
      return {
        min: Math.min(loopRange.startIndex, loopRange.endIndex),
        max: Math.max(loopRange.startIndex, loopRange.endIndex),
      };
    }
    return null;
  }, [loopRange]);

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-xl border border-border/80 bg-card ${heightClass}`}
    >
      {/* Viewer Top Bar: Search + Auto-Follow */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/70 bg-muted/25 px-3.5 py-2.5">
        <div className="relative flex min-w-[200px] flex-1 items-center gap-1.5">
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              ref={searchInputRef}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentMatchPos(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matchingIndices.length > 0) {
                  e.preventDefault();
                  jumpToMatch(e.shiftKey ? -1 : 1);
                } else if (e.key === "Escape") {
                  setSearchQuery("");
                  setCurrentMatchPos(0);
                }
              }}
              placeholder="Search in transcript... (/)"
              aria-label="Search in transcript"
              className="h-9 bg-background pr-9 pl-8 text-xs sm:h-8"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setCurrentMatchPos(0);
                }}
                aria-label="Clear search"
                className="absolute top-1/2 right-1.5 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-6"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            )}
          </div>

          {deferredQuery && (
            <div className="flex shrink-0 items-center gap-1">
              <Badge
                variant="secondary"
                className="h-6 font-mono text-[11px] tabular-nums"
              >
                {matchingIndices.length > 0
                  ? `${(currentMatchPos % matchingIndices.length) + 1} / ${matchingIndices.length}`
                  : "0 matches"}
              </Badge>
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                disabled={matchingIndices.length === 0}
                onClick={() => jumpToMatch(-1)}
                aria-label="Previous match"
                className="size-9 sm:size-6"
              >
                <ChevronUp aria-hidden="true" className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                disabled={matchingIndices.length === 0}
                onClick={() => jumpToMatch(1)}
                aria-label="Next match"
                className="size-9 sm:size-6"
              >
                <ChevronDown aria-hidden="true" className="size-3.5" />
              </Button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 select-none sm:min-h-0">
            <Switch
              size="sm"
              checked={autoFollow}
              onCheckedChange={setAutoFollow}
            />
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <Crosshair aria-hidden="true" className="size-3" />
              Auto-follow
            </span>
          </label>
        </div>
      </div>

      {/* Scrollable Verbatim Transcript Body */}
      <div
        ref={scrollContainerRef}
        className="min-h-0 flex-1 overflow-y-auto px-2 py-3 sm:px-4"
      >
        {displayRows.length === 0 ? (
          <div className="flex h-full min-h-[240px] items-center justify-center text-sm text-muted-foreground">
            No transcript lines to display.
          </div>
        ) : (
          <div className="mx-auto max-w-4xl">
            {/* Optional Opening Header Preview (exact match to copy output) */}
            {options.includeHeader && (
              <div className="mb-3 rounded-lg border border-dashed border-border/80 bg-muted/35 px-3.5 py-2.5 text-sm leading-relaxed text-muted-foreground select-text">
                {DEFAULT_OPENING_HEADER}
              </div>
            )}

            {options.includeTimestamps ? (
              <div className="space-y-0.5">
                {displayRows.map((row) => {
                  const idx = row.index;
                  const isInLoop =
                    loopBounds !== null &&
                    idx >= loopBounds.min &&
                    idx <= loopBounds.max;
                  const isSaved =
                    Boolean(videoId && savedLineIds) &&
                    savedLineIds!.has(
                      makeSavedLineId(
                        videoId!,
                        row.segment.start,
                        row.segment.text
                      )
                    );

                  return (
                    <TranscriptRow
                      key={idx}
                      row={row}
                      isActive={idx === activeSegmentIndex}
                      isLoopStart={idx === loopRange.startIndex}
                      isLoopEnd={idx === loopRange.endIndex}
                      isInLoop={isInLoop}
                      isSaved={isSaved}
                      isCurrentMatch={idx === currentMatchSegmentIndex}
                      searchQuery={deferredQuery}
                      fontSizeClass={rowFontClass}
                      onSeek={onSeek}
                      onSetLoopA={onSetLoopA}
                      onSetLoopB={onSetLoopB}
                      onToggleSaveLine={onToggleSaveLine}
                      onCopyLine={handleCopyLine}
                    />
                  );
                })}
              </div>
            ) : (
              /* Clean Text Mode (no timestamps, verbatim words joined cleanly, still click-to-seek) */
              <div className={`px-2 py-1 text-foreground/90 select-text ${cleanFontClass}`}>
                {displayRows.map((row) => {
                  const idx = row.index;
                  const isActive = idx === activeSegmentIndex;
                  const isInLoop =
                    loopBounds !== null &&
                    idx >= loopBounds.min &&
                    idx <= loopBounds.max;
                  const isCurrentMatch = idx === currentMatchSegmentIndex;

                  return (
                    <React.Fragment key={idx}>
                      <button
                        type="button"
                        data-segment-index={idx}
                        onClick={() => onSeek(row.segment.start, idx)}
                        title={`Click to seek to ${row.segment.timestamp}`}
                        className={[
                          "inline rounded-xs px-0.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          isActive
                            ? "bg-amber-400/35 font-medium text-foreground dark:bg-amber-500/35"
                            : isInLoop
                              ? "bg-amber-500/15"
                              : "hover:bg-muted",
                          isCurrentMatch ? "ring-1 ring-amber-600" : "",
                        ].join(" ")}
                      >
                        {renderHighlightedText(row.displayText, deferredQuery)}
                      </button>{" "}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
