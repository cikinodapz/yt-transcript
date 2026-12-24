import type { HistoryTagMap, SavedLineItem } from "@/types/transcript";

export const PRESET_HISTORY_TAGS = [
  "Freelance",
  "Interview",
  "Podcast",
  "Entertainment",
  "Music",
] as const;

export type PresetHistoryTag = (typeof PRESET_HISTORY_TAGS)[number];

export const HISTORY_TAGS_STORAGE_KEY = "verbatim:historyTags";
export const SAVED_LINES_STORAGE_KEY = "verbatim:savedLines";
export const MAX_HISTORY_TAG_LENGTH = 24;

export type SavedLineInput = Omit<SavedLineItem, "id" | "saved_at"> & {
  id?: string;
  saved_at?: string;
};

function canUseLocalStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function normalizeTag(rawTag: string, existingKnownTags?: string[]): string {
  const collapsed = rawTag.trim().replace(/\s+/g, " ");
  if (!collapsed) return "";
  const clipped = collapsed.slice(0, MAX_HISTORY_TAG_LENGTH).trim();
  if (!clipped) return "";

  const lower = clipped.toLowerCase();
  const presetMatch = PRESET_HISTORY_TAGS.find(
    (preset) => preset.toLowerCase() === lower
  );
  if (presetMatch) return presetMatch;

  if (existingKnownTags) {
    const knownMatch = existingKnownTags.find(
      (tag) => tag.toLowerCase() === lower
    );
    if (knownMatch) return knownMatch;
  }

  return clipped;
}

function dedupeTagsCaseInsensitive(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const normalized = normalizeTag(raw);
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
  }
  return result;
}

export function loadHistoryTags(): HistoryTagMap {
  if (!canUseLocalStorage()) return {};
  try {
    const raw = window.localStorage.getItem(HISTORY_TAGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const clean: HistoryTagMap = {};
    for (const [videoId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof videoId !== "string" || !videoId.trim() || !Array.isArray(value)) {
        continue;
      }
      const stringTags = value.filter((item): item is string => typeof item === "string");
      const deduped = dedupeTagsCaseInsensitive(stringTags);
      if (deduped.length > 0) {
        clean[videoId] = deduped;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveHistoryTags(map: HistoryTagMap): void {
  if (!canUseLocalStorage()) return;
  try {
    window.localStorage.setItem(HISTORY_TAGS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota or storage restriction errors
  }
}

export function getAllKnownTags(map: HistoryTagMap): string[] {
  const seen = new Set<string>();
  const presets: string[] = [];
  for (const tag of PRESET_HISTORY_TAGS) {
    seen.add(tag.toLowerCase());
    presets.push(tag);
  }

  const custom: string[] = [];
  for (const tags of Object.values(map)) {
    if (!Array.isArray(tags)) continue;
    for (const raw of tags) {
      if (typeof raw !== "string") continue;
      const normalized = normalizeTag(raw);
      if (!normalized) continue;
      const key = normalized.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      custom.push(normalized);
    }
  }

  custom.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  return [...presets, ...custom];
}

export function addCustomVideoTag(
  map: HistoryTagMap,
  videoId: string,
  rawTag: string
): HistoryTagMap {
  if (!videoId) return map;
  const known = getAllKnownTags(map);
  const tag = normalizeTag(rawTag, known);
  if (!tag) return map;

  const current = map[videoId] ?? [];
  const lower = tag.toLowerCase();
  if (current.some((existing) => existing.toLowerCase() === lower)) {
    return map;
  }

  return {
    ...map,
    [videoId]: [...current, tag],
  };
}

export function removeVideoTag(
  map: HistoryTagMap,
  videoId: string,
  tag: string
): HistoryTagMap {
  const current = map[videoId];
  if (!current || current.length === 0) return map;

  const lower = tag.trim().replace(/\s+/g, " ").toLowerCase();
  const nextTags = current.filter((existing) => existing.toLowerCase() !== lower);
  if (nextTags.length === current.length) return map;

  const nextMap: HistoryTagMap = { ...map };
  if (nextTags.length === 0) {
    delete nextMap[videoId];
  } else {
    nextMap[videoId] = nextTags;
  }
  return nextMap;
}

export function toggleVideoTag(
  map: HistoryTagMap,
  videoId: string,
  tag: string
): HistoryTagMap {
  if (!videoId) return map;
  const known = getAllKnownTags(map);
  const normalized = normalizeTag(tag, known);
  if (!normalized) return map;

  const current = map[videoId] ?? [];
  const lower = normalized.toLowerCase();
  const hasTag = current.some((existing) => existing.toLowerCase() === lower);

  if (hasTag) {
    return removeVideoTag(map, videoId, normalized);
  }
  return addCustomVideoTag(map, videoId, normalized);
}

/**
 * Deterministic 32-bit FNV-1a hash used only to build a compact, stable key
 * without modifying the underlying verbatim segment text.
 */
function hashVerbatimText(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function makeSavedLineId(
  videoId: string,
  start: number,
  text: string
): string {
  const startMs = Number.isFinite(start) ? Math.round(start * 1000) : 0;
  return `${videoId}::${startMs}::${hashVerbatimText(text)}`;
}

function isValidSavedLineItem(value: unknown): value is SavedLineItem {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    typeof candidate.video_id === "string" &&
    candidate.video_id.length > 0 &&
    typeof candidate.video_title === "string" &&
    typeof candidate.channel === "string" &&
    typeof candidate.timestamp === "string" &&
    typeof candidate.start === "number" &&
    Number.isFinite(candidate.start) &&
    typeof candidate.text === "string" &&
    typeof candidate.saved_at === "string"
  );
}

export function loadSavedLines(): SavedLineItem[] {
  if (!canUseLocalStorage()) return [];
  try {
    const raw = window.localStorage.getItem(SAVED_LINES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const items: SavedLineItem[] = [];
    for (const entry of parsed) {
      if (!isValidSavedLineItem(entry)) continue;
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      items.push(entry);
    }
    return items;
  } catch {
    return [];
  }
}

export function saveSavedLines(list: SavedLineItem[]): void {
  if (!canUseLocalStorage()) return;
  try {
    window.localStorage.setItem(SAVED_LINES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore quota or storage restriction errors
  }
}

export function isLineSaved(
  list: SavedLineItem[],
  videoId: string,
  start: number,
  text: string
): boolean {
  const id = makeSavedLineId(videoId, start, text);
  return list.some((item) => item.id === id);
}

export function removeSavedLine(
  list: SavedLineItem[],
  id: string
): SavedLineItem[] {
  const next = list.filter((item) => item.id !== id);
  return next.length === list.length ? list : next;
}

export function toggleSavedLine(
  list: SavedLineItem[],
  itemInput: SavedLineInput
): SavedLineItem[] {
  const id =
    itemInput.id ??
    makeSavedLineId(itemInput.video_id, itemInput.start, itemInput.text);

  if (list.some((item) => item.id === id)) {
    return list.filter((item) => item.id !== id);
  }

  const nextItem: SavedLineItem = {
    id,
    video_id: itemInput.video_id,
    video_title: itemInput.video_title,
    channel: itemInput.channel,
    timestamp: itemInput.timestamp,
    start: itemInput.start,
    text: itemInput.text,
    saved_at: itemInput.saved_at ?? new Date().toISOString(),
  };

  return [nextItem, ...list];
}
