"use client";

import * as React from "react";
import {
  ArrowRight,
  ClipboardPaste,
  Languages,
  Loader2,
  Video,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AvailableTrack, SourceType } from "@/types/transcript";
import {
  parseTrackKey,
  resolveTrackSourceType,
  trackKey,
} from "@/lib/format";

interface UrlInputBarProps {
  url: string;
  onUrlChange: (value: string) => void;
  onSubmit: (url: string) => void;
  isLoading: boolean;
  availableTracks: AvailableTrack[];
  activeTrackKey: string | null;
  onTrackChange: (track: {
    code: string;
    is_generated: boolean;
    source_type: SourceType;
  }) => void;
  compact?: boolean;
}

export function UrlInputBar({
  url,
  onUrlChange,
  onSubmit,
  isLoading,
  availableTracks,
  activeTrackKey,
  onTrackChange,
  compact = false,
}: UrlInputBarProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed || isLoading) return;
    onSubmit(trimmed);
  };

  const handlePasteClick = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip && clip.trim()) {
        onUrlChange(clip.trim());
        inputRef.current?.focus();
      }
    } catch {
      inputRef.current?.focus();
    }
  };

  const selectedTrack = React.useMemo(() => {
    if (!activeTrackKey) return null;
    return availableTracks.find((t) => trackKey(t) === activeTrackKey) ?? null;
  }, [availableTracks, activeTrackKey]);

  return (
    <form
      onSubmit={handleFormSubmit}
      className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
    >
      <div className="relative flex-1">
        <Video className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={inputRef}
          type="text"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          placeholder="Paste YouTube URL (watch?v=, youtu.be/, shorts/, live/)..."
          aria-label="YouTube video URL"
          disabled={isLoading}
          className={
            compact
              ? "h-10 bg-card pr-20 pl-9 text-sm shadow-xs"
              : "h-12 bg-card pr-20 pl-10 text-base shadow-xs"
          }
        />
        <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-1">
          {url ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => {
                onUrlChange("");
                inputRef.current?.focus();
              }}
              aria-label="Clear URL"
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={handlePasteClick}
              className="text-xs text-muted-foreground hover:text-foreground"
              title="Paste from clipboard"
            >
              <ClipboardPaste className="size-3.5" />
              <span className="hidden sm:inline">Paste</span>
            </Button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        {availableTracks.length > 0 && activeTrackKey && (
          <Select
            value={activeTrackKey}
            disabled={isLoading}
            onValueChange={(value) => {
              if (typeof value === "string" && value !== activeTrackKey) {
                onTrackChange(parseTrackKey(value));
              }
            }}
          >
            <SelectTrigger
              aria-label="Select subtitle track"
              className={
                compact
                  ? "h-10 min-w-[190px] max-w-[260px] bg-card"
                  : "h-12 min-w-[210px] max-w-[280px] bg-card"
              }
            >
              <Languages className="size-3.5 shrink-0 text-muted-foreground" />
              <SelectValue placeholder="Subtitle track">
                {selectedTrack ? (
                  (() => {
                    const st = resolveTrackSourceType(selectedTrack);
                    return (
                      <span className="flex items-center gap-1.5 truncate">
                        <span className="truncate">{selectedTrack.name}</span>
                        <Badge
                          variant="outline"
                          className={
                            st === "whisper_ai"
                              ? "h-4 border-violet-500/35 bg-violet-500/10 px-1.5 text-[10px] text-violet-700 dark:text-violet-300"
                              : st === "auto_generated"
                                ? "h-4 border-amber-500/30 bg-amber-500/10 px-1.5 text-[10px] text-amber-700 dark:text-amber-300"
                                : "h-4 border-emerald-500/30 bg-emerald-500/10 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
                          }
                        >
                          {st === "whisper_ai"
                            ? "AI"
                            : st === "auto_generated"
                              ? "Auto"
                              : "Manual"}
                        </Badge>
                      </span>
                    );
                  })()
                ) : (
                  "Select track"
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="end" className="min-w-[260px]">
              {availableTracks.map((track) => {
                const key = trackKey(track);
                const st = resolveTrackSourceType(track);
                return (
                  <SelectItem key={key} value={key}>
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="truncate">{track.name}</span>
                      <Badge
                        variant="outline"
                        className={
                          st === "whisper_ai"
                            ? "h-4 shrink-0 border-violet-500/35 bg-violet-500/10 px-1.5 text-[10px] text-violet-700 dark:text-violet-300"
                            : st === "auto_generated"
                              ? "h-4 shrink-0 border-amber-500/30 bg-amber-500/10 px-1.5 text-[10px] text-amber-700 dark:text-amber-300"
                              : "h-4 shrink-0 border-emerald-500/30 bg-emerald-500/10 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
                        }
                      >
                        {st === "whisper_ai"
                          ? "AI"
                          : st === "auto_generated"
                            ? "Auto"
                            : "Manual"}
                      </Badge>
                    </span>
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        )}

        <Button
          type="submit"
          disabled={isLoading || !url.trim()}
          size={compact ? "lg" : "lg"}
          className={
            compact
              ? "h-10 shrink-0 px-4 font-medium"
              : "h-12 shrink-0 px-5 text-sm font-medium"
          }
        >
          {isLoading ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              <span>Extracting…</span>
            </>
          ) : (
            <>
              <span>Extract</span>
              <ArrowRight className="size-4" />
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
