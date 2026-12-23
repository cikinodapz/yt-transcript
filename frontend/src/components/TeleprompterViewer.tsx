"use client";

import * as React from "react";
import {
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

interface TeleprompterViewerProps {
  segments: TranscriptSegment[];
  options: ExportOptions;
  activeSegmentIndex: number;
  loopRange: LoopRange;
  fontSize: TranscriptFontSize;
  heightClass: string;
  onSeek: (startSeconds: number, segmentIndex: number) => void;
  onSetLoopA: (segmentIndex: number) => void;
  onSetLoopB: (segmentIndex: number) => void;
  onLoopSingleLine: (segmentIndex: number) => void;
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
  onSeek,
  onSetLoopA,
  onSetLoopB,
  onLoopSingleLine,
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
        className={`flex items-center justify-center rounded-xl border border-border/80 bg-card text-sm text-muted-foreground shadow-xs ${heightClass}`}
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
      className={`flex flex-col justify-between overflow-hidden rounded-xl border border-border/80 bg-card shadow-xs ${heightClass}`}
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

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={currentPos <= 0}
            onClick={() => jumpRelative(-1)}
            className="gap-1"
            title="Previous line (ArrowUp)"
          >
            <ChevronUp className="size-3.5" />
            Prev
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={currentPos >= displayRows.length - 1}
            onClick={() => jumpRelative(1)}
            className="gap-1"
            title="Next line (ArrowDown)"
          >
            Next
            <ChevronDown className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Center Karaoke / Teleprompter Stage */}
      <div className="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto px-5 py-6 text-center sm:px-10">
        {/* Previous context lines */}
        <div className="flex min-h-[56px] w-full max-w-3xl flex-col items-center justify-end gap-1.5">
          {prev2 && (
            <button
              type="button"
              onClick={() => onSeek(prev2.segment.start, prev2.index)}
              className={`line-clamp-1 max-w-2xl text-muted-foreground/35 transition-colors hover:text-muted-foreground/75 ${CONTEXT_TEXT_SIZE[fontSize]}`}
            >
              {prev2.displayText}
            </button>
          )}
          {prev1 && (
            <button
              type="button"
              onClick={() => onSeek(prev1.segment.start, prev1.index)}
              className={`line-clamp-2 max-w-2xl text-muted-foreground/65 transition-colors hover:text-foreground ${CONTEXT_TEXT_SIZE[fontSize]}`}
            >
              {options.includeTimestamps && (
                <span className="mr-2 font-mono text-xs opacity-60">
                  {prev1.segment.timestamp}
                </span>
              )}
              {prev1.displayText}
            </button>
          )}
        </div>

        {/* Active Spotlight Card */}
        <div className="w-full max-w-3xl rounded-2xl border border-amber-500/40 bg-amber-500/[0.08] px-5 py-5 shadow-xs transition-all sm:px-7 sm:py-6 dark:bg-amber-500/12">
          {options.includeTimestamps && (
            <div className="mb-2 flex items-center justify-center gap-2">
              <Badge
                variant="outline"
                className="border-amber-500/40 bg-background/80 font-mono text-[11px] text-amber-700 tabular-nums dark:text-amber-300"
              >
                {activeRow.segment.timestamp}
              </Badge>
              {isLoopingThisLine && (
                <Badge
                  variant="outline"
                  className="border-amber-500/50 bg-amber-500/20 text-[10px] text-amber-800 dark:text-amber-200"
                >
                  <Repeat className="size-2.5" />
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
          <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onSeek(activeRow.segment.start, activeRow.index)}
              className="gap-1 bg-background/80"
            >
              <RotateCcw className="size-3" />
              Replay Line
            </Button>
            <Button
              type="button"
              variant={isLoopingThisLine ? "default" : "outline"}
              size="xs"
              onClick={() => onLoopSingleLine(activeRow.index)}
              className={
                isLoopingThisLine
                  ? "gap-1 bg-amber-500 text-white hover:bg-amber-600"
                  : "gap-1 bg-background/80"
              }
            >
              <Repeat className="size-3" />
              {isLoopingThisLine ? "Stop Loop" : "Loop This Line"}
            </Button>
            <Button
              type="button"
              variant={isLoopA ? "default" : "outline"}
              size="xs"
              onClick={() => onSetLoopA(activeRow.index)}
              className="bg-background/80 font-mono"
              title="Set Loop Start (A)"
            >
              A
            </Button>
            <Button
              type="button"
              variant={isLoopB ? "default" : "outline"}
              size="xs"
              onClick={() => onSetLoopB(activeRow.index)}
              className="bg-background/80 font-mono"
              title="Set Loop End (B)"
            >
              B
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={handleCopyActive}
              className="gap-1 bg-background/80"
            >
              <Copy className="size-3" />
              Copy
            </Button>
          </div>
        </div>

        {/* Upcoming context lines (for anticipation while shadowing) */}
        <div className="flex min-h-[56px] w-full max-w-3xl flex-col items-center justify-start gap-1.5">
          {next1 && (
            <button
              type="button"
              onClick={() => onSeek(next1.segment.start, next1.index)}
              className={`line-clamp-2 max-w-2xl text-foreground/70 transition-colors hover:text-foreground ${CONTEXT_TEXT_SIZE[fontSize]}`}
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
              className={`line-clamp-1 max-w-2xl text-muted-foreground/45 transition-colors hover:text-muted-foreground/80 ${CONTEXT_TEXT_SIZE[fontSize]}`}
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
            className="h-1.5 flex-1 cursor-pointer accent-amber-500"
          />
          <span className="w-10 text-right font-mono text-[11px] text-muted-foreground tabular-nums">
            {progressPct}%
          </span>
        </div>
      </div>
    </div>
  );
}
