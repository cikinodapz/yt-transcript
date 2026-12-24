"use client";

import * as React from "react";
import {
  Bookmark,
  Check,
  Copy,
  Play,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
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
import { copyToClipboard, formatRelativeTime } from "@/lib/format";
import type { SavedLineItem } from "@/types/transcript";

export interface SavedLinesDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: SavedLineItem[];
  activeVideoId: string | null;
  onJumpToLine: (item: SavedLineItem) => void;
  onRemoveLine: (id: string) => void;
  onClearAll?: () => void;
}

interface VideoFilterOption {
  video_id: string;
  video_title: string;
  count: number;
}

export function SavedLinesDrawer({
  open,
  onOpenChange,
  items,
  activeVideoId,
  onJumpToLine,
  onRemoveLine,
  onClearAll,
}: SavedLinesDrawerProps) {
  const [searchQuery, setSearchQuery] = React.useState("");
  const [selectedVideoId, setSelectedVideoId] = React.useState<string>("all");
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const copyTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const uniqueVideos = React.useMemo<VideoFilterOption[]>(() => {
    const map = new Map<string, VideoFilterOption>();
    for (const item of items) {
      const existing = map.get(item.video_id);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(item.video_id, {
          video_id: item.video_id,
          video_title: item.video_title || item.video_id,
          count: 1,
        });
      }
    }
    return Array.from(map.values());
  }, [items]);

  const effectiveVideoId = React.useMemo(() => {
    if (selectedVideoId === "all") return "all";
    return uniqueVideos.some((v) => v.video_id === selectedVideoId)
      ? selectedVideoId
      : "all";
  }, [selectedVideoId, uniqueVideos]);

  const filteredItems = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (effectiveVideoId !== "all" && item.video_id !== effectiveVideoId) {
        return false;
      }
      if (!q) return true;
      return (
        item.text.toLowerCase().includes(q) ||
        item.video_title.toLowerCase().includes(q) ||
        item.channel.toLowerCase().includes(q) ||
        item.timestamp.toLowerCase().includes(q)
      );
    });
  }, [items, effectiveVideoId, searchQuery]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 || effectiveVideoId !== "all";

  const handleResetFilters = React.useCallback(() => {
    setSearchQuery("");
    setSelectedVideoId("all");
  }, []);

  const handleCopyLine = React.useCallback(async (item: SavedLineItem) => {
    const content = `${item.timestamp} ${item.text}`;
    const ok = await copyToClipboard(content);
    if (ok) {
      setCopiedId(item.id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
      }, 1500);
      toast.success(`Copied line ${item.timestamp}`);
    } else {
      toast.error("Failed to copy saved line.");
    }
  }, []);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
      >
        <SheetHeader className="shrink-0 border-b border-border/80 px-4 py-4">
          <div className="flex items-center gap-2 pr-8">
            <Bookmark
              aria-hidden="true"
              className="size-4 text-amber-700 dark:text-amber-400"
            />
            <SheetTitle>Saved lines</SheetTitle>
            <Badge
              variant="secondary"
              className="font-mono text-[11px] tabular-nums"
            >
              {items.length}
            </Badge>
          </div>
          <SheetDescription>
            Jump back to difficult phrases and drill them with A-B loops.
          </SheetDescription>

          {items.length > 0 && (
            <div className="space-y-2 pt-2">
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search saved lines or video..."
                  aria-label="Search saved lines"
                  className="h-10 pr-9 pl-8 text-xs sm:h-8 sm:pr-8"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear saved lines search"
                    className="absolute top-1/2 right-1 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-6"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                )}
              </div>

              {uniqueVideos.length > 1 && uniqueVideos.length <= 5 && (
                <div
                  role="group"
                  aria-label="Filter saved lines by video"
                  className="flex flex-wrap gap-1.5"
                >
                  <button
                    type="button"
                    aria-pressed={effectiveVideoId === "all"}
                    onClick={() => setSelectedVideoId("all")}
                    className={[
                      "inline-flex min-h-9 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7",
                      effectiveVideoId === "all"
                        ? "border-amber-600/45 bg-amber-500/12 text-amber-900 dark:border-amber-400/45 dark:bg-amber-400/15 dark:text-amber-200"
                        : "border-border/80 bg-card text-muted-foreground hover:border-foreground/25 hover:bg-muted/50 hover:text-foreground",
                    ].join(" ")}
                  >
                    <span>All videos</span>
                    <span className="font-mono tabular-nums opacity-80">
                      ({items.length})
                    </span>
                  </button>

                  {uniqueVideos.map((video) => {
                    const isSelected = effectiveVideoId === video.video_id;
                    return (
                      <button
                        key={video.video_id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedVideoId(video.video_id)}
                        title={video.video_title}
                        className={[
                          "inline-flex min-h-9 max-w-full items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7",
                          isSelected
                            ? "border-amber-600/45 bg-amber-500/12 text-amber-900 dark:border-amber-400/45 dark:bg-amber-400/15 dark:text-amber-200"
                            : "border-border/80 bg-card text-muted-foreground hover:border-foreground/25 hover:bg-muted/50 hover:text-foreground",
                        ].join(" ")}
                      >
                        <span className="max-w-[160px] truncate">
                          {video.video_title}
                        </span>
                        <span className="shrink-0 font-mono tabular-nums opacity-80">
                          ({video.count})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {uniqueVideos.length > 5 && (
                <div>
                  <select
                    aria-label="Filter saved lines by video"
                    value={effectiveVideoId}
                    onChange={(e) => setSelectedVideoId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8"
                  >
                    <option value="all">All videos ({items.length})</option>
                    {uniqueVideos.map((video) => (
                      <option key={video.video_id} value={video.video_id}>
                        {video.video_title} ({video.count})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="space-y-2 p-3">
            {items.length === 0 ? (
              <div className="flex flex-col items-center px-4 py-14 text-center">
                <span className="flex size-10 items-center justify-center rounded-xl border border-border/80 bg-muted/50 text-muted-foreground">
                  <Bookmark aria-hidden="true" className="size-5" />
                </span>
                <p className="mt-3 text-sm font-medium text-foreground">
                  No saved lines yet
                </p>
                <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-muted-foreground">
                  While shadowing a video, click the bookmark button on any
                  transcript line or teleprompter card to save tricky phrases
                  for quick replay.
                </p>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="flex flex-col items-center px-4 py-12 text-center">
                <p className="text-xs text-muted-foreground">
                  No saved lines match your current search or video filter.
                </p>
                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleResetFilters}
                    className="mt-3 h-10 px-3 text-xs sm:h-8"
                  >
                    Reset filters
                  </Button>
                )}
              </div>
            ) : (
              filteredItems.map((item) => {
                const isCurrentVideo = item.video_id === activeVideoId;
                const isCopied = copiedId === item.id;
                const savedAgo = item.saved_at
                  ? formatRelativeTime(item.saved_at)
                  : "";

                return (
                  <div
                    key={item.id}
                    className={[
                      "rounded-lg border transition-colors",
                      isCurrentVideo
                        ? "border-amber-600/35 bg-amber-500/[0.04] dark:border-amber-400/30 dark:bg-amber-400/[0.06]"
                        : "border-border/75 bg-card hover:border-border",
                    ].join(" ")}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToLine(item);
                        onOpenChange(false);
                      }}
                      className="block w-full rounded-t-lg p-3 pb-2.5 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    >
                      <div className="flex items-center gap-2">
                        <span className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-600/35 bg-amber-500/12 px-1.5 py-0.5 font-mono text-[11px] font-medium text-amber-900 tabular-nums dark:border-amber-400/35 dark:bg-amber-400/15 dark:text-amber-200">
                          <Play
                            aria-hidden="true"
                            className="size-2.5 fill-current"
                          />
                          {item.timestamp}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                          {item.video_title}
                        </span>
                        {isCurrentVideo && (
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Current
                          </span>
                        )}
                      </div>

                      <p className="mt-2 text-sm leading-relaxed break-words text-foreground">
                        {item.text}
                      </p>
                    </button>

                    <div className="flex items-center justify-between gap-2 border-t border-border/60 px-3 py-1.5">
                      <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                        {item.channel && (
                          <span className="truncate">{item.channel}</span>
                        )}
                        {item.channel && savedAgo && (
                          <span aria-hidden="true">·</span>
                        )}
                        {savedAgo && (
                          <span className="shrink-0">{savedAgo}</span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => handleCopyLine(item)}
                          aria-label={`Copy saved line at ${item.timestamp} from ${item.video_title}`}
                          className="h-9 gap-1 px-2 text-muted-foreground hover:text-foreground sm:h-7"
                        >
                          {isCopied ? (
                            <Check
                              aria-hidden="true"
                              className="size-3.5 text-amber-700 dark:text-amber-300"
                            />
                          ) : (
                            <Copy aria-hidden="true" className="size-3.5" />
                          )}
                          <span>{isCopied ? "Copied" : "Copy"}</span>
                        </Button>

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => onRemoveLine(item.id)}
                          aria-label={`Remove saved line at ${item.timestamp} from ${item.video_title}`}
                          title="Remove saved line"
                          className="size-9 text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:size-7"
                        >
                          <Trash2 aria-hidden="true" className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {onClearAll && items.length > 0 && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border/80 bg-muted/25 px-4 py-2.5">
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {hasActiveFilters
                ? `${filteredItems.length} of ${items.length} shown`
                : `${items.length} saved ${items.length === 1 ? "line" : "lines"}`}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onClearAll}
              className="h-9 gap-1 px-2.5 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:h-7"
            >
              <Trash2 aria-hidden="true" className="size-3" />
              Clear all
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
