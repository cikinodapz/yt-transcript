"use client";

import * as React from "react";
import {
  AlertCircle,
  Captions,
  Check,
  Clock,
  Cpu,
  FileText,
  Gauge,
  History,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  X,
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
import type { HistoryItem, HistoryTagMap } from "@/types/transcript";
import { formatDuration, formatRelativeTime } from "@/lib/format";
import {
  getAllKnownTags,
  MAX_HISTORY_TAG_LENGTH,
} from "@/lib/practiceStorage";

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
  historyTags: HistoryTagMap;
  onToggleTag: (videoId: string, tag: string) => void;
  onAddCustomTag: (videoId: string, rawTag: string) => void;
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
  historyTags,
  onToggleTag,
  onAddCustomTag,
}: HistorySidebarProps) {
  const [filter, setFilter] = React.useState("");
  const [selectedTag, setSelectedTag] = React.useState<string>("all");
  const [editingVideoId, setEditingVideoId] = React.useState<string | null>(
    null
  );
  const [customTagInput, setCustomTagInput] = React.useState("");

  const allKnownTags = React.useMemo(
    () => getAllKnownTags(historyTags),
    [historyTags]
  );

  const tagCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      const tags = historyTags[item.video_id] ?? [];
      for (const tag of tags) {
        const key = tag.toLowerCase();
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return counts;
  }, [items, historyTags]);

  const effectiveTag = React.useMemo(() => {
    if (selectedTag === "all") return "all";
    const match = allKnownTags.find(
      (tag) => tag.toLowerCase() === selectedTag.toLowerCase()
    );
    return match ?? "all";
  }, [selectedTag, allKnownTags]);

  const filteredItems = React.useMemo(() => {
    const q = filter.trim().toLowerCase();
    const targetTagLower =
      effectiveTag === "all" ? null : effectiveTag.toLowerCase();

    return items.filter((item) => {
      const itemTags = historyTags[item.video_id] ?? [];
      if (
        targetTagLower &&
        !itemTags.some((tag) => tag.toLowerCase() === targetTagLower)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.channel.toLowerCase().includes(q) ||
        item.video_id.toLowerCase().includes(q) ||
        itemTags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [items, historyTags, effectiveTag, filter]);

  const handleToggleEditor = React.useCallback((videoId: string) => {
    setEditingVideoId((prev) => {
      if (prev === videoId) return null;
      setCustomTagInput("");
      return videoId;
    });
  }, []);

  const handleSubmitCustomTag = React.useCallback(
    (event: React.FormEvent<HTMLFormElement>, videoId: string) => {
      event.preventDefault();
      const trimmed = customTagInput.trim();
      if (!trimmed) return;
      onAddCustomTag(videoId, trimmed);
      setCustomTagInput("");
    },
    [customTagInput, onAddCustomTag]
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
      >
        <SheetHeader className="shrink-0 border-b border-border/80 px-4 py-4">
          <div className="flex items-center gap-2 pr-8">
            <History aria-hidden="true" className="size-4 text-muted-foreground" />
            <SheetTitle>Cached history</SheetTitle>
            <Badge
              variant="secondary"
              className="font-mono text-[11px] tabular-nums"
            >
              {items.length}
            </Badge>
          </div>
          <SheetDescription>
            Select any previously extracted video or filter by practice tag.
          </SheetDescription>

          {items.length > 0 && (
            <div className="space-y-2 pt-2">
              <div
                role="group"
                aria-label="Filter cached history by tag"
                className="flex flex-wrap gap-1.5"
              >
                <button
                  type="button"
                  aria-pressed={effectiveTag === "all"}
                  onClick={() => setSelectedTag("all")}
                  className={[
                    "inline-flex min-h-9 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7",
                    effectiveTag === "all"
                      ? "border-amber-600/45 bg-amber-500/12 text-amber-900 dark:border-amber-400/45 dark:bg-amber-400/15 dark:text-amber-200"
                      : "border-border/80 bg-card text-muted-foreground hover:border-foreground/25 hover:bg-muted/50 hover:text-foreground",
                  ].join(" ")}
                >
                  <span>All</span>
                  <span className="font-mono tabular-nums opacity-80">
                    ({items.length})
                  </span>
                </button>

                {allKnownTags.map((tag) => {
                  const isSelected =
                    effectiveTag !== "all" &&
                    effectiveTag.toLowerCase() === tag.toLowerCase();
                  const count = tagCounts.get(tag.toLowerCase()) ?? 0;
                  return (
                    <button
                      key={tag}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelectedTag(tag)}
                      className={[
                        "inline-flex min-h-9 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7",
                        isSelected
                          ? "border-amber-600/45 bg-amber-500/12 text-amber-900 dark:border-amber-400/45 dark:bg-amber-400/15 dark:text-amber-200"
                          : "border-border/80 bg-card text-muted-foreground hover:border-foreground/25 hover:bg-muted/50 hover:text-foreground",
                      ].join(" ")}
                    >
                      <span>{tag}</span>
                      {count > 0 && (
                        <span className="font-mono tabular-nums opacity-80">
                          ({count})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {items.length > 3 && (
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder="Filter history by title, channel, or tag..."
                    aria-label="Filter cached history"
                    className="h-9 pr-8 pl-8 text-xs sm:h-8"
                  />
                  {filter && (
                    <button
                      type="button"
                      onClick={() => setFilter("")}
                      aria-label="Clear history search"
                      className="absolute top-1/2 right-1 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-6"
                    >
                      <X aria-hidden="true" className="size-3.5" />
                    </button>
                  )}
                </div>
              )}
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
              <div className="flex flex-col items-center px-4 py-12 text-center">
                <p className="text-xs text-muted-foreground">
                  {items.length === 0
                    ? "No cached transcripts yet. Paste a YouTube URL to extract your first video."
                    : effectiveTag !== "all"
                      ? `No cached videos tagged "${effectiveTag}"${filter.trim() ? " matching your search" : ""}.`
                      : "No cached videos match your filter."}
                </p>
                {items.length > 0 &&
                  (effectiveTag !== "all" || filter.trim().length > 0) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedTag("all");
                        setFilter("");
                      }}
                      className="mt-3 h-10 px-3 text-xs sm:h-8"
                    >
                      Show all
                    </Button>
                  )}
              </div>
            ) : (
              filteredItems.map((item) => {
                const isCurrent = item.video_id === activeVideoId;
                const isManual = item.source_type === "manual";
                const isWhisper = item.source_type === "whisper_ai";
                const itemTags = historyTags[item.video_id] ?? [];
                const isTagEditorOpen = editingVideoId === item.video_id;

                return (
                  <div
                    key={`${item.video_id}-${item.language}-${item.source_type}`}
                    className={[
                      "group rounded-lg border transition-colors",
                      isCurrent
                        ? "border-foreground/35 bg-muted/70"
                        : "border-border/70 bg-card hover:border-border",
                    ].join(" ")}
                  >
                    <div className="relative flex items-stretch">
                      <button
                        type="button"
                        onClick={() => {
                          onSelect(item);
                          onOpenChange(false);
                        }}
                        className="flex min-w-0 flex-1 items-start gap-3 rounded-t-lg p-2.5 pr-11 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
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

                    {/* Assigned Tags & Tag Editor Toggle (separate from select button) */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-border/60 px-2.5 py-1.5">
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                        {itemTags.length > 0 ? (
                          itemTags.map((tag) => (
                            <span
                              key={tag}
                              className="inline-flex items-center rounded border border-border/80 bg-muted/60 px-1.5 py-0.5 text-[10px] font-medium text-foreground/90"
                            >
                              {tag}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-muted-foreground">
                            Untagged
                          </span>
                        )}
                      </div>

                      <Button
                        type="button"
                        variant={isTagEditorOpen ? "secondary" : "ghost"}
                        size="xs"
                        aria-expanded={isTagEditorOpen}
                        aria-label={
                          isTagEditorOpen
                            ? `Close tag editor for ${item.title}`
                            : `Edit tags for ${item.title}`
                        }
                        onClick={() => handleToggleEditor(item.video_id)}
                        className="h-9 shrink-0 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground sm:h-6"
                      >
                        <Tag aria-hidden="true" className="size-3" />
                        <span>
                          {isTagEditorOpen
                            ? "Done"
                            : itemTags.length > 0
                              ? "Edit tags"
                              : "Add tag"}
                        </span>
                      </Button>
                    </div>

                    {/* Inline Accessible Tag Editor */}
                    {isTagEditorOpen && (
                      <div className="space-y-2 border-t border-border/60 bg-muted/25 px-2.5 py-2.5">
                        <div
                          role="group"
                          aria-label={`Assign tags to ${item.title}`}
                          className="flex flex-wrap gap-1.5"
                        >
                          {allKnownTags.map((tag) => {
                            const isAssigned = itemTags.some(
                              (t) => t.toLowerCase() === tag.toLowerCase()
                            );
                            return (
                              <button
                                key={tag}
                                type="button"
                                aria-pressed={isAssigned}
                                onClick={() => onToggleTag(item.video_id, tag)}
                                className={[
                                  "inline-flex min-h-9 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-6",
                                  isAssigned
                                    ? "border-amber-700 bg-amber-700 text-white hover:bg-amber-800 dark:border-amber-400 dark:bg-amber-400 dark:text-neutral-950 dark:hover:bg-amber-300"
                                    : "border-border/80 bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                                ].join(" ")}
                              >
                                {isAssigned && (
                                  <Check aria-hidden="true" className="size-3" />
                                )}
                                <span>{tag}</span>
                              </button>
                            );
                          })}
                        </div>

                        <form
                          onSubmit={(e) =>
                            handleSubmitCustomTag(e, item.video_id)
                          }
                          className="flex items-center gap-1.5"
                        >
                          <Input
                            value={customTagInput}
                            onChange={(e) => setCustomTagInput(e.target.value)}
                            maxLength={MAX_HISTORY_TAG_LENGTH}
                            placeholder="Custom tag..."
                            aria-label={`Add custom tag for ${item.title}`}
                            className="h-9 flex-1 bg-background text-xs sm:h-7"
                          />
                          <Button
                            type="submit"
                            variant="outline"
                            size="xs"
                            disabled={!customTagInput.trim()}
                            className="h-9 shrink-0 gap-1 px-2.5 text-xs sm:h-7 sm:px-2"
                          >
                            <Plus aria-hidden="true" className="size-3" />
                            Add
                          </Button>
                        </form>
                      </div>
                    )}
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
