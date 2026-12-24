"use client";

import * as React from "react";
import {
  Captions,
  Clock,
  Cpu,
  Gauge,
  Loader2,
  Play,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { TOPIC_PACKS } from "@/data/topicPacks";
import { formatDuration } from "@/lib/format";
import type { TopicPackId } from "@/types/transcript";

export interface TopicPacksProps {
  onSelectVideo: (videoId: string) => void;
  isLoading?: boolean;
}

export function TopicPacks({
  onSelectVideo,
  isLoading = false,
}: TopicPacksProps) {
  const [activePackId, setActivePackId] = React.useState<TopicPackId>(
    TOPIC_PACKS[0]?.id ?? "remote-client"
  );
  const [selectedVideoId, setSelectedVideoId] = React.useState<string | null>(
    null
  );
  const tabRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const activePack = React.useMemo(
    () =>
      TOPIC_PACKS.find((pack) => pack.id === activePackId) ?? TOPIC_PACKS[0],
    [activePackId]
  );

  const handleTabKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      const count = TOPIC_PACKS.length;
      if (count === 0) return;

      let nextIndex: number | null = null;
      if (event.key === "ArrowRight") {
        nextIndex = (index + 1) % count;
      } else if (event.key === "ArrowLeft") {
        nextIndex = (index - 1 + count) % count;
      } else if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = count - 1;
      }

      if (nextIndex !== null) {
        event.preventDefault();
        const nextPack = TOPIC_PACKS[nextIndex];
        if (nextPack) {
          setActivePackId(nextPack.id);
          tabRefs.current[nextIndex]?.focus();
        }
      }
    },
    []
  );

  if (!activePack) return null;

  return (
    <section
      aria-labelledby="practice-starter-packs-heading"
      className="mt-10 space-y-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="practice-starter-packs-heading"
          className="text-xs font-medium text-muted-foreground"
        >
          Practice starter packs
        </h2>
        <span className="text-[11px] text-muted-foreground">
          Pick a topic to start shadowing
        </span>
      </div>

      {/* Category tabs that wrap cleanly on mobile without horizontal overflow */}
      <div
        role="tablist"
        aria-label="Practice topic packs"
        className="flex flex-wrap gap-1.5"
      >
        {TOPIC_PACKS.map((pack, index) => {
          const isSelected = pack.id === activePack.id;
          return (
            <button
              key={pack.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={`topic-pack-tab-${pack.id}`}
              aria-selected={isSelected}
              aria-controls={`topic-pack-panel-${pack.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActivePackId(pack.id)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
              className={[
                "inline-flex min-h-10 items-center rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8 sm:px-2.5",
                isSelected
                  ? "border-amber-600/45 bg-amber-500/12 text-amber-900 dark:border-amber-400/45 dark:bg-amber-400/15 dark:text-amber-200"
                  : "border-border/80 bg-card text-muted-foreground hover:border-foreground/25 hover:bg-muted/50 hover:text-foreground",
              ].join(" ")}
            >
              {pack.label}
            </button>
          );
        })}
      </div>

      {/* Active Pack Description & Verified Starter Videos */}
      <div
        role="tabpanel"
        id={`topic-pack-panel-${activePack.id}`}
        aria-labelledby={`topic-pack-tab-${activePack.id}`}
        className="space-y-2.5"
      >
        <p className="text-xs leading-relaxed text-muted-foreground">
          {activePack.description}
        </p>

        <div className="grid grid-cols-1 gap-2">
          {activePack.videos.map((video) => {
            const isManual = video.source_type === "manual";
            const isWhisper = video.source_type === "whisper_ai";
            const isThisLoading = isLoading && selectedVideoId === video.video_id;

            return (
              <button
                key={video.video_id}
                type="button"
                disabled={isLoading}
                onClick={() => {
                  setSelectedVideoId(video.video_id);
                  onSelectVideo(video.video_id);
                }}
                className="group flex min-h-14 w-full items-start gap-3 rounded-xl border border-border/80 bg-card p-2.5 text-left transition-colors hover:border-foreground/25 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 sm:p-3"
              >
                <div className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-md bg-muted sm:w-32">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={video.thumbnail_url}
                    alt={video.title}
                    width={160}
                    height={90}
                    loading="lazy"
                    className="size-full object-cover"
                  />
                  <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[10px] font-medium text-white tabular-nums">
                    {formatDuration(video.duration_seconds)}
                  </span>
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="line-clamp-2 text-xs leading-snug font-medium text-foreground sm:text-sm">
                      {video.title}
                    </p>
                    <span className="mt-0.5 inline-flex shrink-0 items-center text-muted-foreground transition-colors group-hover:text-amber-700 dark:group-hover:text-amber-300">
                      {isThisLoading ? (
                        <Loader2
                          aria-hidden="true"
                          className="size-3.5 animate-spin text-amber-700 dark:text-amber-300"
                        />
                      ) : (
                        <Play aria-hidden="true" className="size-3.5" />
                      )}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                    <span className="truncate font-medium text-foreground/85">
                      {video.channel}
                    </span>

                    <Badge
                      variant="outline"
                      className={
                        isManual || isWhisper
                          ? "h-4 border-foreground/20 bg-muted/60 px-1.5 text-[10px] text-foreground"
                          : "h-4 border-amber-500/35 bg-amber-500/10 px-1.5 text-[10px] text-amber-800 dark:text-amber-300"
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
                      <Clock aria-hidden="true" className="size-2.5" />
                      {formatDuration(video.duration_seconds)}
                    </span>

                    <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
                      <Gauge aria-hidden="true" className="size-2.5" />
                      {video.estimated_wpm} WPM
                    </span>
                  </div>

                  <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {video.focus_note}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
