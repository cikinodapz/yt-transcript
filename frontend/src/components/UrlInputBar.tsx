"use client";

import * as React from "react";
import {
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
        <Video
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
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
              ? "h-11 bg-card pr-20 pl-9 text-sm sm:h-10"
              : "h-12 bg-card pr-20 pl-10 text-base"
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
              className="size-9 text-muted-foreground hover:text-foreground sm:size-7"
            >
              <X aria-hidden="true" className="size-3.5" />
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={handlePasteClick}
              className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground sm:h-7 sm:px-2"
              title="Paste from clipboard"
            >
              <ClipboardPaste aria-hidden="true" className="size-3.5" />
              <span className="hidden sm:inline">Paste</span>
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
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
                  ? "h-11 min-w-0 flex-1 bg-card sm:h-10 sm:w-auto sm:min-w-[190px] sm:max-w-[260px] sm:flex-none"
                  : "h-12 min-w-0 flex-1 bg-card sm:w-auto sm:min-w-[210px] sm:max-w-[280px] sm:flex-none"
              }
            >
              <Languages
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground"
              />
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
                            st === "manual"
                              ? "h-4 border-foreground/20 bg-muted/60 px-1.5 text-[10px] text-foreground"
                              : "h-4 border-border bg-muted/40 px-1.5 text-[10px] text-muted-foreground"
                          }
                        >
                          {st === "whisper_ai"
                            ? "Whisper"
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
            <SelectContent align="end" className="min-w-[240px]">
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
                          st === "manual"
                            ? "h-4 shrink-0 border-foreground/20 bg-muted/60 px-1.5 text-[10px] text-foreground"
                            : "h-4 shrink-0 border-border bg-muted/40 px-1.5 text-[10px] text-muted-foreground"
                        }
                      >
                        {st === "whisper_ai"
                          ? "Whisper"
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
          size="lg"
          className={
            compact
              ? "h-11 shrink-0 px-4 font-medium sm:h-10"
              : "h-12 w-full shrink-0 px-5 text-sm font-medium sm:w-auto"
          }
        >
          {isLoading ? (
            <>
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              <span>Extracting...</span>
            </>
          ) : (
            <span>Extract</span>
          )}
        </Button>
      </div>
    </form>
  );
}
