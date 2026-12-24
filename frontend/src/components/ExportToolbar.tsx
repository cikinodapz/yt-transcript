"use client";

import * as React from "react";
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FileText,
  Repeat,
  Scissors,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type {
  ExportOptions,
  LoopRange,
  TranscriptResponse,
  TranscriptSegment,
} from "@/types/transcript";
import {
  buildSafeFilename,
  copyToClipboard,
  formatTranscriptMarkdown,
  formatTranscriptText,
  triggerFileDownload,
} from "@/lib/format";

interface ExportToolbarProps {
  transcript: TranscriptResponse;
  options: ExportOptions;
  onOptionsChange: (next: ExportOptions) => void;
  loopRange: LoopRange;
}

/**
 * Parse a user-typed timestamp like "1:30" or "1:05:10" into seconds,
 * returning null if invalid.
 */
function parseTimestampInput(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const parts = cleaned.split(":").map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function findSegmentIndexAtOrAfter(
  segments: TranscriptSegment[],
  seconds: number
): number {
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].start >= seconds - 0.5) return i;
  }
  return Math.max(0, segments.length - 1);
}

function findSegmentIndexAtOrBefore(
  segments: TranscriptSegment[],
  seconds: number
): number {
  let best = 0;
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].start <= seconds + 0.5) best = i;
    else break;
  }
  return best;
}

export function ExportToolbar({
  transcript,
  options,
  onOptionsChange,
  loopRange,
}: ExportToolbarProps) {
  const segments = transcript.segments;
  const firstTimestamp = segments[0]?.timestamp ?? "0:00";
  const lastTimestamp =
    segments.length > 0 ? segments[segments.length - 1].timestamp : "0:00";

  const [copiedAll, setCopiedAll] = React.useState(false);
  const [showRangePanel, setShowRangePanel] = React.useState(false);
  const [rangeStartText, setRangeStartText] = React.useState(firstTimestamp);
  const [rangeEndText, setRangeEndText] = React.useState(lastTimestamp);

  const hasValidLoop =
    loopRange.startIndex !== null && loopRange.endIndex !== null;

  const resolvedRange = React.useMemo(() => {
    if (segments.length === 0) return { startIndex: 0, endIndex: 0 };
    const startSec = parseTimestampInput(rangeStartText);
    const endSec = parseTimestampInput(rangeEndText);
    const startIdx =
      startSec !== null
        ? findSegmentIndexAtOrAfter(segments, startSec)
        : 0;
    const endIdx =
      endSec !== null
        ? findSegmentIndexAtOrBefore(segments, endSec)
        : segments.length - 1;

    return {
      startIndex: Math.min(startIdx, endIdx),
      endIndex: Math.max(startIdx, endIdx),
    };
  }, [segments, rangeStartText, rangeEndText]);

  const rangePreview = React.useMemo(() => {
    if (!showRangePanel || segments.length === 0) return null;
    const { lineCount, wordCount } = formatTranscriptText(
      segments,
      options,
      resolvedRange
    );
    return {
      startTs: segments[resolvedRange.startIndex]?.timestamp ?? "0:00",
      endTs: segments[resolvedRange.endIndex]?.timestamp ?? lastTimestamp,
      lineCount,
      wordCount,
    };
  }, [showRangePanel, segments, options, resolvedRange, lastTimestamp]);

  const handleCopyAll = async () => {
    const { text, lineCount, wordCount } = formatTranscriptText(
      segments,
      options
    );
    if (!text) {
      toast.error("Nothing to copy: transcript is empty.");
      return;
    }
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1800);
      toast.success("Copied full verbatim transcript", {
        description: `${lineCount.toLocaleString()} lines · ${wordCount.toLocaleString()} words${
          options.includeHeader ? " · with opening header" : ""
        }${options.includeTimestamps ? "" : " · clean text"}`,
      });
    } else {
      toast.error("Clipboard access failed. Please copy manually.");
    }
  };

  const handleCopyRange = async () => {
    const { text, lineCount, wordCount } = formatTranscriptText(
      segments,
      options,
      resolvedRange
    );
    if (!text) {
      toast.error("Selected range has no transcript lines.");
      return;
    }
    const startTs = segments[resolvedRange.startIndex]?.timestamp ?? "0:00";
    const endTs = segments[resolvedRange.endIndex]?.timestamp ?? lastTimestamp;
    const ok = await copyToClipboard(text);
    if (ok) {
      toast.success(`Copied range ${startTs} – ${endTs}`, {
        description: `${lineCount.toLocaleString()} lines · ${wordCount.toLocaleString()} words verbatim`,
      });
    } else {
      toast.error("Clipboard access failed.");
    }
  };

  const handleApplyLoopToRange = () => {
    if (loopRange.startIndex === null || loopRange.endIndex === null) return;
    const a = Math.min(loopRange.startIndex, loopRange.endIndex);
    const b = Math.max(loopRange.startIndex, loopRange.endIndex);
    setRangeStartText(segments[a]?.timestamp ?? "0:00");
    setRangeEndText(segments[b]?.timestamp ?? lastTimestamp);
  };

  const handleDownloadTxt = () => {
    const range = showRangePanel ? resolvedRange : undefined;
    const { text, lineCount } = formatTranscriptText(segments, options, range);
    if (!text) {
      toast.error("Transcript is empty.");
      return;
    }
    const filename = buildSafeFilename(
      transcript.title,
      transcript.video_id,
      "txt"
    );
    triggerFileDownload(text, filename, "text/plain");
    toast.success(`Downloaded ${filename}`, {
      description: `${lineCount.toLocaleString()} verbatim lines saved as plain text`,
    });
  };

  const handleDownloadMd = () => {
    const range = showRangePanel ? resolvedRange : undefined;
    const md = formatTranscriptMarkdown(transcript, options, range);
    const filename = buildSafeFilename(
      transcript.title,
      transcript.video_id,
      "md"
    );
    triggerFileDownload(md, filename, "text/markdown");
    toast.success(`Downloaded ${filename}`, {
      description: "Saved verbatim transcript with video metadata",
    });
  };

  return (
    <div className="rounded-xl border border-border/80 bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 sm:px-4">
        {/* Left: Primary Copy & Export Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={handleCopyAll}
            className="h-10 gap-1.5 px-3 font-medium sm:h-8 sm:px-2.5"
          >
            {copiedAll ? (
              <>
                <Check aria-hidden="true" className="size-3.5" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy aria-hidden="true" className="size-3.5" />
                <span>Copy all</span>
              </>
            )}
          </Button>

          <Button
            type="button"
            variant={showRangePanel ? "secondary" : "outline"}
            size="sm"
            onClick={() => setShowRangePanel((prev) => !prev)}
            className="h-10 gap-1.5 px-3 sm:h-8 sm:px-2.5"
          >
            <Scissors aria-hidden="true" className="size-3.5" />
            <span>Copy range</span>
          </Button>

          <Separator orientation="vertical" className="hidden h-5 sm:block" />

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDownloadTxt}
            className="h-10 gap-1.5 px-3 sm:h-8 sm:px-2.5"
          >
            <FileText aria-hidden="true" className="size-3.5" />
            <span>.txt</span>
            <Download
              aria-hidden="true"
              className="size-3 text-muted-foreground"
            />
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDownloadMd}
            className="h-10 gap-1.5 px-3 sm:h-8 sm:px-2.5"
          >
            <FileCode2 aria-hidden="true" className="size-3.5" />
            <span>.md</span>
            <Download
              aria-hidden="true"
              className="size-3 text-muted-foreground"
            />
          </Button>
        </div>

        {/* Right: Verbatim Format Toggles */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 select-none sm:min-h-0">
            <Switch
              size="sm"
              checked={options.includeTimestamps}
              onCheckedChange={(checked) =>
                onOptionsChange({ ...options, includeTimestamps: checked })
              }
            />
            <span className="font-medium text-foreground/90">
              {options.includeTimestamps ? "Timestamps" : "Clean text"}
            </span>
          </label>

          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 select-none sm:min-h-0">
            <Switch
              size="sm"
              checked={options.includeHeader}
              onCheckedChange={(checked) =>
                onOptionsChange({ ...options, includeHeader: checked })
              }
            />
            <span className="text-muted-foreground">Opening header</span>
          </label>

          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 select-none sm:min-h-0">
            <Switch
              size="sm"
              checked={options.hideNonSpeechTags}
              onCheckedChange={(checked) =>
                onOptionsChange({ ...options, hideNonSpeechTags: checked })
              }
            />
            <span className="text-muted-foreground">Hide [Music] tags</span>
          </label>
        </div>
      </div>

      {/* Expandable Copy Range Selector Bar */}
      {showRangePanel && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-muted/35 px-3.5 py-2.5 sm:px-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-foreground">Range:</span>
            <div className="flex items-center gap-1.5">
              <Input
                value={rangeStartText}
                onChange={(e) => setRangeStartText(e.target.value)}
                aria-label="Range start timestamp"
                placeholder="0:00"
                className="h-9 w-20 bg-background font-mono text-xs tabular-nums sm:h-7"
              />
              <span className="text-muted-foreground">to</span>
              <Input
                value={rangeEndText}
                onChange={(e) => setRangeEndText(e.target.value)}
                aria-label="Range end timestamp"
                placeholder={lastTimestamp}
                className="h-9 w-20 bg-background font-mono text-xs tabular-nums sm:h-7"
              />
            </div>

            {hasValidLoop && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={handleApplyLoopToRange}
                className="h-9 gap-1 border-amber-500/40 bg-amber-500/10 px-2.5 text-amber-900 hover:bg-amber-500/20 sm:h-7 sm:px-2 dark:text-amber-300"
              >
                <Repeat aria-hidden="true" className="size-3" />
                Use A-B loop
              </Button>
            )}

            {rangePreview && (
              <Badge
                variant="secondary"
                className="font-mono text-[11px] font-normal tabular-nums"
              >
                {rangePreview.startTs} – {rangePreview.endTs} ·{" "}
                {rangePreview.lineCount} lines · {rangePreview.wordCount} words
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              onClick={handleCopyRange}
              className="h-9 gap-1 px-2.5 sm:h-7 sm:px-2"
            >
              <Copy aria-hidden="true" className="size-3" />
              Copy range
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => setShowRangePanel(false)}
              aria-label="Close range selector"
              className="size-9 sm:size-7"
            >
              <X aria-hidden="true" className="size-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
