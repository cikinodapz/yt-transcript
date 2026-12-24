"use client";

import * as React from "react";
import {
  AlertCircle,
  Captions,
  Clock,
  Cpu,
  FileText,
  Gauge,
  History,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import type { HistoryItem } from "@/types/transcript";
import { formatDuration, formatRelativeTime } from "@/lib/format";

interface HistorySidebarProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: HistoryItem[];
  isLoading: boolean;
  error?: string | null;
  onRetry?: () => void;
  activeVideoId: string | null;
  onSelect: (item: HistoryItem) => void;
  onDelete: (videoId: string) => void;
}

export function HistorySidebar({
  open,
  onOpenChange,
  items,
  isLoading,
  error = null,
  onRetry,
  activeVideoId,
  onSelect,
  onDelete,
}: HistorySidebarProps) {
  const [filter, setFilter] = React.useState("");

  const filteredItems = React.useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.channel.toLowerCase().includes(q) ||
        item.video_id.toLowerCase().includes(q)
    );
  }, [items, filter]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
      >
        <SheetHeader className="shrink-0 border-b border-border/80 px-4 py-4">
          <div className="flex items-center gap-2">
            <History aria-hidden="true" className="size-4 text-muted-foreground" />
            <SheetTitle>Cached history</SheetTitle>
            <Badge variant="secondary" className="font-mono text-[11px]">
              {items.length}
            </Badge>
          </div>
          <SheetDescription>
            Select any previously extracted video to open from local cache.
          </SheetDescription>

          {items.length > 3 && (
            <div className="relative pt-2">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 mt-1 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter history..."
                aria-label="Filter cached history"
                className="h-9 pl-8 text-xs sm:h-8"
              />
            </div>
          )}
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="space-y-2 p-3">
            {error && (
              <div
                role="alert"
                className="flex items-start justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle
                    aria-hidden="true"
                    className="mt-0.5 size-3.5 shrink-0"
                  />
                  <span>{error}</span>
                </div>
                {onRetry && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={onRetry}
                    className="h-8 shrink-0 gap-1 border-destructive/30 bg-background text-foreground hover:bg-muted sm:h-6"
                  >
                    <RefreshCw aria-hidden="true" className="size-3" />
                    Retry
                  </Button>
                )}
              </div>
            )}

            {isLoading && items.length === 0 ? (
              <div className="space-y-2" aria-busy="true" aria-label="Loading cached history">
                {[0, 1, 2].map((n) => (
                  <div
                    key={n}
                    className="flex gap-3 rounded-lg border border-border/60 bg-card p-2.5"
                  >
                    <div className="aspect-video w-20 shrink-0 rounded-md bg-muted" />
                    <div className="flex-1 space-y-2 py-0.5">
                      <div className="h-3.5 w-4/5 rounded bg-muted" />
                      <div className="h-3 w-1/2 rounded bg-muted" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                {items.length === 0
                  ? "No cached transcripts yet. Paste a YouTube URL to extract your first video."
                  : "No cached videos match your filter."}
              </div>
            ) : (
              filteredItems.map((item) => {
                const isCurrent = item.video_id === activeVideoId;
                const isManual = item.source_type === "manual";
                const isWhisper = item.source_type === "whisper_ai";
                return (
                  <div
                    key={`${item.video_id}-${item.language}-${item.source_type}`}
                    className={[
                      "group relative flex items-stretch rounded-lg border transition-colors",
                      isCurrent
                        ? "border-foreground/35 bg-muted/70"
                        : "border-border/70 bg-card hover:border-border hover:bg-muted/45",
                    ].join(" ")}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(item);
                        onOpenChange(false);
                      }}
                      className="flex min-w-0 flex-1 items-start gap-3 rounded-lg p-2.5 pr-11 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {item.thumbnail_url && (
                        <div className="relative aspect-video w-20 shrink-0 overflow-hidden rounded-md bg-muted">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={item.thumbnail_url}
                            alt={item.title}
                            width={160}
                            height={90}
                            className="size-full object-cover"
                            loading="lazy"
                          />
                          <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[9px] text-white tabular-nums">
                            {formatDuration(item.duration_seconds)}
                          </span>
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="line-clamp-2 text-xs leading-snug font-medium text-foreground">
                          {item.title}
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {item.channel}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px] text-muted-foreground">
                          <Badge
                            variant="outline"
                            className={
                              isManual || isWhisper
                                ? "h-4 border-foreground/20 bg-muted/60 px-1 text-[10px] text-foreground"
                                : "h-4 border-amber-500/35 bg-amber-500/10 px-1 text-[10px] text-amber-800 dark:text-amber-300"
                            }
                          >
                            {isManual ? (
                              <ShieldCheck aria-hidden="true" className="size-2.5" />
                            ) : isWhisper ? (
                              <Cpu aria-hidden="true" className="size-2.5" />
                            ) : (
                              <Captions aria-hidden="true" className="size-2.5" />
                            )}
                            {isManual ? "Manual" : isWhisper ? "Whisper" : "Auto"}
                          </Badge>
                          <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
                            <FileText aria-hidden="true" className="size-2.5" />
                            {item.word_count.toLocaleString()}w
                          </span>
                          <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
                            <Gauge aria-hidden="true" className="size-2.5" />
                            {item.estimated_wpm}
                          </span>
                          {item.extracted_at && (
                            <span className="inline-flex items-center gap-0.5">
                              <Clock aria-hidden="true" className="size-2.5" />
                              {formatRelativeTime(item.extracted_at)}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => onDelete(item.video_id)}
                      aria-label={`Delete ${item.title} from history`}
                      title="Delete from cache"
                      className="absolute top-1.5 right-1.5 size-9 text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:size-7"
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
