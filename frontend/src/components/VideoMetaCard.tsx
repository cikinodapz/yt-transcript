"use client";

import * as React from "react";
import {
  Clock,
  Cpu,
  Database,
  ExternalLink,
  FileText,
  Gauge,
  ListOrdered,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { TranscriptResponse } from "@/types/transcript";
import { formatDuration, getWpmPace } from "@/lib/format";

interface VideoMetaCardProps {
  transcript: TranscriptResponse;
  isRefreshing: boolean;
  onRefresh: () => void;
  whisperAvailable?: boolean;
  isWhisperRunning?: boolean;
  onTranscribeWhisper?: () => void;
}

export function VideoMetaCard({
  transcript,
  isRefreshing,
  onRefresh,
  whisperAvailable = false,
  isWhisperRunning = false,
  onTranscribeWhisper,
}: VideoMetaCardProps) {
  const isManual = transcript.source_type === "manual";
  const isWhisper = transcript.source_type === "whisper_ai";
  const pace = getWpmPace(transcript.stats.estimated_wpm);
  const youtubeUrl = `https://www.youtube.com/watch?v=${transcript.video_id}`;

  return (
    <Card className="gap-0 overflow-hidden border border-border/80 bg-card py-0 shadow-xs ring-0">
      <div className="flex flex-col gap-3.5 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <div className="flex min-w-0 items-start gap-3.5">
          {transcript.thumbnail_url && (
            <a
              href={youtubeUrl}
              target="_blank"
              rel="noreferrer"
              className="group relative hidden aspect-video w-28 shrink-0 overflow-hidden rounded-lg border border-border/70 bg-muted sm:block"
              title="Open video on YouTube"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={transcript.thumbnail_url}
                alt={transcript.title}
                className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                loading="lazy"
              />
              <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[10px] font-medium text-white tabular-nums">
                {formatDuration(transcript.duration_seconds)}
              </span>
            </a>
          )}

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {isManual ? (
                <Badge
                  variant="outline"
                  className="border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                >
                  <ShieldCheck className="size-3" />
                  Manual Caption
                </Badge>
              ) : isWhisper ? (
                <Badge
                  variant="outline"
                  className="border-violet-500/35 bg-violet-500/10 text-violet-700 dark:text-violet-300"
                >
                  <Cpu className="size-3" />
                  Whisper AI (Local)
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                >
                  <Sparkles className="size-3" />
                  Auto-Generated
                </Badge>
              )}

              <Badge variant="secondary" className="font-normal">
                {transcript.language_name}
              </Badge>

              {transcript.cached && (
                <Badge
                  variant="outline"
                  className="border-border bg-muted/60 text-muted-foreground"
                >
                  <Database className="size-3" />
                  Cached
                </Badge>
              )}

              <Badge variant="outline" className={pace.badgeClass}>
                <Gauge className="size-3" />
                <span className="font-mono tabular-nums">
                  {transcript.stats.estimated_wpm} WPM
                </span>
                <span className="hidden md:inline">· {pace.label}</span>
              </Badge>
            </div>

            <div className="flex items-start gap-1.5">
              <h1 className="line-clamp-2 text-base font-semibold tracking-tight text-foreground sm:text-lg">
                <a
                  href={youtubeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                >
                  {transcript.title}
                </a>
              </h1>
              <a
                href={youtubeUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1 shrink-0 text-muted-foreground hover:text-foreground"
                aria-label="Open on YouTube"
              >
                <ExternalLink className="size-3.5" />
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="font-medium text-foreground/80">
                {transcript.channel}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <Clock className="size-3" />
                {formatDuration(transcript.duration_seconds)}
              </span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <FileText className="size-3" />
                {transcript.stats.word_count.toLocaleString()} words
              </span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <ListOrdered className="size-3" />
                {transcript.stats.segment_count.toLocaleString()} lines
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 self-end sm:self-center">
          {whisperAvailable && onTranscribeWhisper && !isWhisper && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onTranscribeWhisper}
                    disabled={isWhisperRunning || isRefreshing}
                    className="gap-1.5 border-violet-500/35 bg-violet-500/10 text-violet-700 hover:bg-violet-500/20 dark:text-violet-300"
                  />
                }
              >
                <Cpu className="size-3.5" />
                <span>AI English</span>
              </TooltipTrigger>
              <TooltipContent>
                Transcribe English directly from video audio using local Whisper AI (GPU)
              </TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onRefresh}
                  disabled={isRefreshing || isWhisperRunning}
                  className="gap-1.5"
                />
              }
            >
              <RefreshCw
                className={`size-3.5 ${isRefreshing ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </TooltipTrigger>
            <TooltipContent>
              {isWhisper
                ? "Re-run local Whisper AI transcription from video audio"
                : "Bypass local cache and re-fetch latest captions from YouTube"}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </Card>
  );
}
