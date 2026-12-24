"use client";

import * as React from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import {
  Check,
  LayoutPanelLeft,
  Maximize2,
  RotateCcw,
  SlidersHorizontal,
  Type,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import {
  DEFAULT_LAYOUT_CONFIG,
  type ShadowingLayoutPreset,
  type SplitRatio,
  type StudioLayoutConfig,
  type TranscriptFontSize,
} from "@/types/transcript";

interface LayoutCustomizerProps {
  config: StudioLayoutConfig;
  onChange: (next: StudioLayoutConfig) => void;
}

interface PresetOption {
  id: ShadowingLayoutPreset;
  label: string;
  description: string;
}

const PRESET_OPTIONS: PresetOption[] = [
  {
    id: "split-left",
    label: "Split Left",
    description: "Video left · Text right",
  },
  {
    id: "split-right",
    label: "Split Right",
    description: "Text left · Video right",
  },
  {
    id: "theater",
    label: "Theater",
    description: "Video top · Text below",
  },
  {
    id: "teleprompter",
    label: "Teleprompter",
    description: "Big karaoke spotlight",
  },
  {
    id: "mini-float",
    label: "Mini Float",
    description: "Full text · Corner video",
  },
];

const RATIO_OPTIONS: { id: SplitRatio; label: string; hint: string }[] = [
  { id: "compact", label: "Compact", hint: "35%" },
  { id: "balanced", label: "Balanced", hint: "42%" },
  { id: "wide", label: "Wide", hint: "52%" },
];

const FONT_OPTIONS: { id: TranscriptFontSize; label: string }[] = [
  { id: "sm", label: "S" },
  { id: "md", label: "M" },
  { id: "lg", label: "L" },
  { id: "xl", label: "XL" },
];

function PresetWireframe({
  preset,
  active,
}: {
  preset: ShadowingLayoutPreset;
  active: boolean;
}) {
  const videoTone = active
    ? "bg-foreground/85"
    : "bg-muted-foreground/45 group-hover:bg-foreground/65";
  const textTone = active
    ? "bg-amber-500/75"
    : "bg-muted-foreground/25 group-hover:bg-muted-foreground/40";
  const lineTone = active ? "bg-foreground/25" : "bg-muted-foreground/20";

  if (preset === "split-left") {
    return (
      <div className="flex h-8 w-12 gap-1 rounded border border-border/80 bg-background p-1">
        <div className={`h-4 w-4 shrink-0 rounded-[2px] ${videoTone}`} />
        <div className="flex flex-1 flex-col gap-1 pt-0.5">
          <div className={`h-1 w-full rounded-full ${lineTone}`} />
          <div className={`h-1.5 w-full rounded-full ${textTone}`} />
          <div className={`h-1 w-3/4 rounded-full ${lineTone}`} />
        </div>
      </div>
    );
  }

  if (preset === "split-right") {
    return (
      <div className="flex h-8 w-12 gap-1 rounded border border-border/80 bg-background p-1">
        <div className="flex flex-1 flex-col gap-1 pt-0.5">
          <div className={`h-1 w-full rounded-full ${lineTone}`} />
          <div className={`h-1.5 w-full rounded-full ${textTone}`} />
          <div className={`h-1 w-3/4 rounded-full ${lineTone}`} />
        </div>
        <div className={`h-4 w-4 shrink-0 rounded-[2px] ${videoTone}`} />
      </div>
    );
  }

  if (preset === "theater") {
    return (
      <div className="flex h-8 w-12 flex-col items-center gap-1 rounded border border-border/80 bg-background p-1">
        <div className={`h-3 w-7 rounded-[2px] ${videoTone}`} />
        <div className="flex w-full flex-col gap-0.5">
          <div className={`h-1 w-full rounded-full ${textTone}`} />
          <div className={`h-0.5 w-4/5 rounded-full ${lineTone}`} />
        </div>
      </div>
    );
  }

  if (preset === "teleprompter") {
    return (
      <div className="flex h-8 w-12 gap-1 rounded border border-border/80 bg-background p-1">
        <div className={`h-3.5 w-3.5 shrink-0 self-center rounded-[2px] ${videoTone}`} />
        <div className="flex flex-1 flex-col items-center justify-center gap-1">
          <div className={`h-0.5 w-4/5 rounded-full ${lineTone}`} />
          <div className={`h-2 w-full rounded-[2px] ${textTone}`} />
          <div className={`h-0.5 w-3/4 rounded-full ${lineTone}`} />
        </div>
      </div>
    );
  }

  // mini-float
  return (
    <div className="relative flex h-8 w-12 flex-col gap-1 rounded border border-border/80 bg-background p-1">
      <div className={`h-1 w-full rounded-full ${lineTone}`} />
      <div className={`h-1.5 w-3/4 rounded-full ${textTone}`} />
      <div className={`h-1 w-1/2 rounded-full ${lineTone}`} />
      <div
        className={`absolute right-1 bottom-1 h-2.5 w-4 rounded-[2px] ring-1 ring-background ${videoTone}`}
      />
    </div>
  );
}

export function LayoutCustomizer({ config, onChange }: LayoutCustomizerProps) {
  const activePreset =
    PRESET_OPTIONS.find((p) => p.id === config.preset) ?? PRESET_OPTIONS[0];
  const supportsRatio =
    config.preset === "split-left" ||
    config.preset === "split-right" ||
    config.preset === "theater";

  const isDefault =
    config.preset === DEFAULT_LAYOUT_CONFIG.preset &&
    config.splitRatio === DEFAULT_LAYOUT_CONFIG.splitRatio &&
    config.fontSize === DEFAULT_LAYOUT_CONFIG.fontSize &&
    config.zenTop === DEFAULT_LAYOUT_CONFIG.zenTop;

  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10 gap-1.5 px-3 sm:h-8 sm:px-2.5"
            aria-label="Customize shadowing layout"
          />
        }
      >
        <LayoutPanelLeft
          aria-hidden="true"
          className="size-3.5 text-muted-foreground"
        />
        <span className="hidden sm:inline">{activePreset.label}</span>
        <SlidersHorizontal
          aria-hidden="true"
          className="size-3 text-muted-foreground"
        />
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner
          align="end"
          side="bottom"
          sideOffset={8}
          className="isolate z-50"
        >
          <PopoverPrimitive.Popup className="z-50 w-[min(332px,calc(100vw-1.5rem))] origin-(--transform-origin) rounded-xl border border-border bg-popover p-3.5 text-popover-foreground shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
            <div className="flex items-center justify-between pb-2.5">
              <div>
                <p className="text-xs font-semibold text-foreground">
                  Shadowing layout
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Switch layouts anytime while the video keeps playing
                </p>
              </div>
              {!isDefault && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => onChange(DEFAULT_LAYOUT_CONFIG)}
                  className="gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <RotateCcw aria-hidden="true" className="size-3" />
                  Reset
                </Button>
              )}
            </div>

            {/* 5 Visual Layout Preset Cards */}
            <div className="grid grid-cols-2 gap-1.5">
              {PRESET_OPTIONS.map((opt, idx) => {
                const active = config.preset === opt.id;
                const isLastOdd =
                  PRESET_OPTIONS.length % 2 === 1 &&
                  idx === PRESET_OPTIONS.length - 1;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChange({ ...config, preset: opt.id })}
                    className={[
                      "group relative flex min-h-12 items-center gap-2.5 rounded-lg border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isLastOdd ? "col-span-2" : "",
                      active
                        ? "border-foreground/50 bg-muted/80"
                        : "border-border/70 bg-card/60 hover:border-border hover:bg-muted/40",
                    ].join(" ")}
                  >
                    <PresetWireframe preset={opt.id} active={active} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-foreground">
                        {opt.label}
                      </p>
                      <p className="truncate text-[10px] text-muted-foreground">
                        {opt.description}
                      </p>
                    </div>
                    {active && (
                      <Check
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-foreground"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <Separator className="my-3" />

            {/* Split / Video Size Ratio */}
            {supportsRatio && (
              <div className="mb-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-foreground/90">
                    {config.preset === "theater" ? "Video width" : "Video split"}
                  </span>
                  <span className="text-muted-foreground">
                    {config.preset === "theater"
                      ? config.splitRatio === "compact"
                        ? "Small"
                        : config.splitRatio === "wide"
                          ? "Large"
                          : "Medium"
                      : RATIO_OPTIONS.find((r) => r.id === config.splitRatio)
                          ?.hint}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted/60 p-1">
                  {RATIO_OPTIONS.map((opt) => {
                    const active = config.splitRatio === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onChange({ ...config, splitRatio: opt.id })
                        }
                        className={[
                          "min-h-8 rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7",
                          active
                            ? "bg-background text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                        ].join(" ")}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Transcript Font Size */}
            <div className="mb-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1 font-medium text-foreground/90">
                  <Type
                    aria-hidden="true"
                    className="size-3 text-muted-foreground"
                  />
                  Transcript text size
                </span>
                <span className="font-mono text-muted-foreground uppercase">
                  {config.fontSize}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1 rounded-lg bg-muted/60 p-1">
                {FONT_OPTIONS.map((opt) => {
                  const active = config.fontSize === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChange({ ...config, fontSize: opt.id })}
                      className={[
                        "min-h-8 rounded-md py-1 font-mono text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7",
                        active
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      ].join(" ")}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <Separator className="my-2.5" />

            {/* Zen Focus Toggle */}
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-1 py-1 select-none">
              <div className="space-y-0.5">
                <p className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <Maximize2
                    aria-hidden="true"
                    className="size-3 text-muted-foreground"
                  />
                  Zen focus (hide top cards)
                </p>
                <p className="text-[10px] text-muted-foreground">
                  Expand video and transcript to fill screen height
                </p>
              </div>
              <Switch
                size="sm"
                checked={config.zenTop}
                onCheckedChange={(checked) =>
                  onChange({ ...config, zenTop: checked })
                }
              />
            </label>
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
