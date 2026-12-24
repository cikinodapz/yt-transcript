"use client";

import * as React from "react";
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Copy,
  Repeat,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type {
  ExportOptions,
  LoopRange,
  TranscriptFontSize,
  TranscriptSegment,
} from "@/types/transcript";
import { copyToClipboard, getDisplaySegments } from "@/lib/format";
import { makeSavedLineId } from "@/lib/practiceStorage";

interface TeleprompterViewerProps {
  segments: TranscriptSegment[];
  options: ExportOptions;
  activeSegmentIndex: number;
  loopRange: LoopRange;
  fontSize: TranscriptFontSize;
  heightClass: string;
  videoId?: string;
  savedLineIds?: ReadonlySet<string>;
  onSeek: (startSeconds: number, segmentIndex: number) => void;
  onSetLoopA: (segmentIndex: number) => void;
  onSetLoopB: (segmentIndex: number) => void;
  onLoopSingleLine: (segmentIndex: number) => void;
  onToggleSaveLine?: (segment: TranscriptSegment) => void;
}

const ACTIVE_TEXT_SIZE: Record<TranscriptFontSize, string> = {
  sm: "text-xl leading-snug sm:text-2xl",
  md: "text-2xl leading-snug sm:text-[28px]",
  lg: "text-[26px] leading-snug sm:text-[32px]",
  xl: "text-3xl leading-snug sm:text-4xl",
};

const CONTEXT_TEXT_SIZE: Record<TranscriptFontSize, string> = {
  sm: "text-sm",
  md: "text-[15px]",
  lg: "text-base",
  xl: "text-lg",
};

export function TeleprompterViewer({
  segments,
  options,
  activeSegmentIndex,
  loopRange,
  fontSize,
  heightClass,
  videoId,
  savedLineIds,
  onSeek,
  onSetLoopA,
  onSetLoopB,
  onLoopSingleLine,
  onToggleSaveLine,
}: TeleprompterViewerProps) {
  const displayRows = React.useMemo(
    () => getDisplaySegments(segments, options.hideNonSpeechTags),
    [segments, options.hideNonSpeechTags]
  );

  // Locate current display row index (defaults to 0 before playback starts)
  const currentPos = React.useMemo(() => {
    if (displayRows.length === 0) return -1;
    if (activeSegmentIndex < 0) return 0;
    const exact = displayRows.findIndex((r) => r.index === activeSegmentIndex);
    if (exact >= 0) return exact;
    let nearest = 0;
    for (let i = 0; i < displayRows.length; i++) {
      if (displayRows[i].index <= activeSegmentIndex) nearest = i;
      else break;
    }
    return nearest;
  }, [displayRows, activeSegmentIndex]);

  const activeRow = currentPos >= 0 ? displayRows[currentPos] : null;

  const jumpRelative = React.useCallback(
    (delta: number) => {
      if (displayRows.length === 0) return;
      const nextPos = Math.max(
        0,
        Math.min(displayRows.length - 1, currentPos + delta)
      );
      const target = displayRows[nextPos];
      if (target) {
        onSeek(target.segment.start, target.index);
      }
    },
    [displayRows, currentPos, onSeek]
  );

  // Up / Down arrows navigate lines cleanly in Teleprompter mode
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isEditable || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "ArrowUp") {
        e.preventDefault();
        jumpRelative(-1);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        jumpRelative(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [jumpRelative]);

  if (!activeRow) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl border border-border/80 bg-card text-sm text-muted-foreground ${heightClass}`}
      >
        No transcript lines to display.
      </div>
    );
  }

  const prev2 = currentPos >= 2 ? displayRows[currentPos - 2] : null;
  const prev1 = currentPos >= 1 ? displayRows[currentPos - 1] : null;
  const next1 =
    currentPos + 1 < displayRows.length ? displayRows[currentPos + 1] : null;
  const next2 =
    currentPos + 2 < displayRows.length ? displayRows[currentPos + 2] : null;

  const isLoopingThisLine =
    loopRange.startIndex === activeRow.index &&
    loopRange.endIndex === activeRow.index;
  const isLoopA = loopRange.startIndex === activeRow.index;
  const isLoopB = loopRange.endIndex === activeRow.index;
  const isSaved =
    Boolean(videoId && savedLineIds) &&
    savedLineIds!.has(
      makeSavedLineId(
        videoId!,
        activeRow.segment.start,
        activeRow.segment.text
      )
    );
  const progressPct =
    displayRows.length > 1
      ? Math.round((currentPos / (displayRows.length - 1)) * 100)
      : 100;

  const handleCopyActive = async () => {
    const content = options.includeTimestamps
      ? `${activeRow.segment.timestamp} ${activeRow.displayText}`
      : activeRow.displayText;
    const ok = await copyToClipboard(content);
    if (ok) {
      toast.success(`Copied line ${activeRow.segment.timestamp}`);
    } else {
      toast.error("Failed to copy line.");
    }
  };

  return (
    <div
      className={`flex flex-col justify-between overflow-hidden rounded-xl border border-border/80 bg-card ${heightClass}`}
    >
      {/* Top Bar: Line Progress + Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/25 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs">
          <Badge variant="secondary" className="font-mono text-[11px] tabular-nums">
            Line {currentPos + 1} / {displayRows.length}
          </Badge>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {activeRow.segment.timestamp}
          </span>
          <span className="hidden text-[11px] text-muted-foreground sm:inline">
            · Use{" "}
            <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">
              ↑
            </kbd>{" "}
            <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">
              ↓
            </kbd>{" "}
            to step lines
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={currentPos <= 0}
            onClick={() => jumpRelative(-1)}
            className="h-9 gap-1 px-2.5 sm:h-7 sm:px-2"
            title="Previous line (ArrowUp)"
          >
            <ChevronUp aria-hidden="true" className="size-3.5" />
            Prev
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={currentPos >= displayRows.length - 1}
            onClick={() => jumpRelative(1)}
            className="h-9 gap-1 px-2.5 sm:h-7 sm:px-2"
            title="Next line (ArrowDown)"
          >
            Next
            <ChevronDown aria-hidden="true" className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Center Karaoke / Teleprompter Stage */}
      <div className="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto px-5 py-6 text-center sm:px-10">
        {/* Previous context lines (full AA contrast, differentiated by scale) */}
        <div className="flex min-h-[56px] w-full max-w-3xl flex-col items-center justify-end gap-1.5">
          {prev2 && (
            <button
              type="button"
              onClick={() => onSeek(prev2.segment.start, prev2.index)}
              className="line-clamp-1 max-w-2xl rounded px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
            >
              {prev2.displayText}
            </button>
          )}
          {prev1 && (
            <button
              type="button"
              onClick={() => onSeek(prev1.segment.start, prev1.index)}
              className={`line-clamp-2 max-w-2xl rounded px-1.5 py-0.5 text-foreground/80 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${CONTEXT_TEXT_SIZE[fontSize]}`}
            >
              {options.includeTimestamps && (
                <span className="mr-2 font-mono text-xs text-muted-foreground">
                  {prev1.segment.timestamp}
                </span>
              )}
              {prev1.displayText}
            </button>
          )}
        </div>

        {/* Active Spotlight Card */}
        <div className="w-full max-w-3xl rounded-2xl border border-amber-500/45 bg-amber-500/[0.08] px-5 py-5 transition-colors sm:px-7 sm:py-6 dark:bg-amber-500/12">
          {options.includeTimestamps && (
            <div className="mb-2 flex items-center justify-center gap-2">
              <Badge
                variant="outline"
                className="border-amber-600/40 bg-background/90 font-mono text-[11px] text-amber-800 tabular-nums dark:text-amber-300"
              >
                {activeRow.segment.timestamp}
              </Badge>
              {isLoopingThisLine && (
                <Badge
                  variant="outline"
                  className="border-amber-600/50 bg-amber-500/20 text-[10px] text-amber-900 dark:text-amber-200"
                >
                  <Repeat aria-hidden="true" className="size-2.5" />
                  Looping line
                </Badge>
              )}
            </div>
          )}

          <p
            className={`font-semibold tracking-[-0.015em] text-foreground select-text ${ACTIVE_TEXT_SIZE[fontSize]}`}
          >
            {activeRow.displayText}
          </p>

          {/* Inline Shadowing Actions */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onSeek(activeRow.segment.start, activeRow.index)}
              className="h-9 gap-1 bg-background/90 px-2.5 sm:h-7 sm:px-2"
            >
              <RotateCcw aria-hidden="true" className="size-3" />
              Replay line
            </Button>
            <Button
              type="button"
              variant={isLoopingThisLine ? "default" : "outline"}
              size="xs"
              onClick={() => onLoopSingleLine(activeRow.index)}
              className={
                isLoopingThisLine
                  ? "h-9 gap-1 bg-amber-700 px-2.5 text-white hover:bg-amber-800 sm:h-7 sm:px-2 dark:bg-amber-400 dark:text-neutral-950 dark:hover:bg-amber-300"
                  : "h-9 gap-1 bg-background/90 px-2.5 sm:h-7 sm:px-2"
              }
            >
              <Repeat aria-hidden="true" className="size-3" />
              {isLoopingThisLine ? "Stop loop" : "Loop this line"}
            </Button>
            <Button
              type="button"
              variant={isLoopA ? "default" : "outline"}
              size="xs"
              onClick={() => onSetLoopA(activeRow.index)}
              className={
                isLoopA
                  ? "h-9 min-w-9 bg-amber-700 font-mono text-white hover:bg-amber-800 sm:h-7 sm:min-w-7 dark:bg-amber-400 dark:text-neutral-950 dark:hover:bg-amber-300"
                  : "h-9 min-w-9 bg-background/90 font-mono sm:h-7 sm:min-w-7"
              }
              title="Set Loop Start (A)"
              aria-pressed={isLoopA}
            >
              A
            </Button>
            <Button
              type="button"
              variant={isLoopB ? "default" : "outline"}
              size="xs"
              onClick={() => onSetLoopB(activeRow.index)}
              className={
                isLoopB
                  ? "h-9 min-w-9 bg-amber-700 font-mono text-white hover:bg-amber-800 sm:h-7 sm:min-w-7 dark:bg-amber-400 dark:text-neutral-950 dark:hover:bg-amber-300"
                  : "h-9 min-w-9 bg-background/90 font-mono sm:h-7 sm:min-w-7"
              }
              title="Set Loop End (B)"
              aria-pressed={isLoopB}
            >
              B
            </Button>
            {onToggleSaveLine && (
              <Button
                type="button"
                variant={isSaved ? "default" : "outline"}
                size="xs"
                onClick={() => onToggleSaveLine(activeRow.segment)}
                aria-pressed={isSaved}
                aria-label={
                  isSaved
                    ? `Remove saved line at ${activeRow.segment.timestamp}`
                    : `Save line at ${activeRow.segment.timestamp}`
                }
                title={isSaved ? "Remove saved line" : "Save line for practice"}
                className={
                  isSaved
                    ? "h-9 gap-1 bg-amber-700 px-2.5 text-white hover:bg-amber-800 sm:h-7 sm:px-2 dark:bg-amber-400 dark:text-neutral-950 dark:hover:bg-amber-300"
                    : "h-9 gap-1 bg-background/90 px-2.5 sm:h-7 sm:px-2"
                }
              >
                <Bookmark
                  aria-hidden="true"
                  className={`size-3 ${isSaved ? "fill-current" : ""}`}
                />
                {isSaved ? "Saved" : "Save"}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={handleCopyActive}
              className="h-9 gap-1 bg-background/90 px-2.5 sm:h-7 sm:px-2"
            >
              <Copy aria-hidden="true" className="size-3" />
              Copy
            </Button>
          </div>
        </div>

        {/* Upcoming context lines (full AA contrast, differentiated by scale) */}
        <div className="flex min-h-[56px] w-full max-w-3xl flex-col items-center justify-start gap-1.5">
          {next1 && (
            <button
              type="button"
              onClick={() => onSeek(next1.segment.start, next1.index)}
              className={`line-clamp-2 max-w-2xl rounded px-1.5 py-0.5 text-foreground/80 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${CONTEXT_TEXT_SIZE[fontSize]}`}
            >
              {options.includeTimestamps && (
                <span className="mr-2 font-mono text-xs text-muted-foreground">
                  {next1.segment.timestamp}
                </span>
              )}
              {next1.displayText}
            </button>
          )}
          {next2 && (
            <button
              type="button"
              onClick={() => onSeek(next2.segment.start, next2.index)}
              className="line-clamp-1 max-w-2xl rounded px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
            >
              {next2.displayText}
            </button>
          )}
        </div>
      </div>

      {/* Bottom Progress Scrubber */}
      <div className="border-t border-border/70 bg-muted/20 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={0}
            max={Math.max(0, displayRows.length - 1)}
            value={currentPos}
            onChange={(e) => {
              const idx = Number(e.target.value);
              const row = displayRows[idx];
              if (row) onSeek(row.segment.start, row.index);
            }}
            aria-label="Jump to transcript line"
            className="h-2 flex-1 cursor-pointer accent-amber-600"
          />
          <span className="w-10 text-right font-mono text-[11px] text-muted-foreground tabular-nums">
            {progressPct}%
          </span>
        </div>
      </div>
    </div>
  );
}
