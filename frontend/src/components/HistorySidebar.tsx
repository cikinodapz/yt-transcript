"use client";

import * as React from "react";
import {
  Clock,
  Cpu,
  FileText,
  Gauge,
  History,
  Search,
  ShieldCheck,
  Sparkles,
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
import { ScrollArea } from "@/components/ui/scroll-area";
import type { HistoryItem } from "@/types/transcript";
import { formatDuration, formatRelativeTime } from "@/lib/format";

interface HistorySidebarProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: HistoryItem[];
  isLoading: boolean;
  activeVideoId: string | null;
  onSelect: (item: HistoryItem) => void;
  onDelete: (videoId: string) => void;
}

export function HistorySidebar({
  open,
  onOpenChange,
  items,
  isLoading,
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
        className="flex w-full flex-col gap-0 p-0 sm:max-w-md"
      >
        <SheetHeader className="border-b border-border/80 px-4 py-4">
          <div className="flex items-center gap-2">
            <History className="size-4 text-muted-foreground" />
            <SheetTitle>Cached History</SheetTitle>
            <Badge variant="secondary" className="font-mono text-[11px]">
              {items.length}
            </Badge>
          </div>
          <SheetDescription>
            Click any previously extracted video to open instantly from local
            cache.
          </SheetDescription>

          {items.length > 3 && (
            <div className="relative pt-2">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 mt-1 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter history…"
                className="h-8 pl-8 text-xs"
              />
            </div>
          )}
        </SheetHeader>

        <ScrollArea className="flex-1">
          <div className="space-y-2 p-3">
            {isLoading && items.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                Loading history…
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
                    onClick={() => {
                      onSelect(item);
                      onOpenChange(false);
                    }}
                    className={[
                      "group relative flex cursor-pointer gap-3 rounded-lg border p-2.5 transition-colors",
                      isCurrent
                        ? "border-foreground/30 bg-muted/70"
                        : "border-border/70 bg-card hover:border-border hover:bg-muted/45",
                    ].join(" ")}
                  >
                    {item.thumbnail_url && (
                      <div className="relative aspect-video w-20 shrink-0 overflow-hidden rounded-md bg-muted">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.thumbnail_url}
                          alt={item.title}
                          className="size-full object-cover"
                          loading="lazy"
                        />
                        <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[9px] text-white tabular-nums">
                          {formatDuration(item.duration_seconds)}
                        </span>
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1 pr-6">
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
                            isManual
                              ? "h-4 border-emerald-500/30 bg-emerald-500/10 px-1 text-[10px] text-emerald-700 dark:text-emerald-300"
                              : isWhisper
                                ? "h-4 border-violet-500/35 bg-violet-500/10 px-1 text-[10px] text-violet-700 dark:text-violet-300"
                                : "h-4 border-amber-500/30 bg-amber-500/10 px-1 text-[10px] text-amber-700 dark:text-amber-300"
                          }
                        >
                          {isManual ? (
                            <ShieldCheck className="size-2.5" />
                          ) : isWhisper ? (
                            <Cpu className="size-2.5" />
                          ) : (
                            <Sparkles className="size-2.5" />
                          )}
                          {isManual ? "Manual" : isWhisper ? "AI" : "Auto"}
                        </Badge>
                        <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
                          <FileText className="size-2.5" />
                          {item.word_count.toLocaleString()}w
                        </span>
                        <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
                          <Gauge className="size-2.5" />
                          {item.estimated_wpm}
                        </span>
                        {item.extracted_at && (
                          <span className="inline-flex items-center gap-0.5">
                            <Clock className="size-2.5" />
                            {formatRelativeTime(item.extracted_at)}
                          </span>
                        )}
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete(item.video_id);
                      }}
                      aria-label={`Delete ${item.title} from history`}
                      title="Delete from cache"
                      className="absolute top-2 right-2 text-muted-foreground opacity-70 hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
