export type SourceType = "manual" | "auto_generated";

export interface AvailableTrack {
  code: string;
  name: string;
  is_generated: boolean;
}

export interface TranscriptStats {
  segment_count: number;
  word_count: number;
  estimated_wpm: number;
}

export interface TranscriptSegment {
  start: number;
  duration: number;
  timestamp: string;
  text: string;
}

export interface TranscriptResponse {
  video_id: string;
  title: string;
  channel: string;
  thumbnail_url: string;
  duration_seconds: number;
  language: string;
  language_name: string;
  source_type: SourceType;
  cached: boolean;
  extracted_at: string;
  available_tracks: AvailableTrack[];
  stats: TranscriptStats;
  segments: TranscriptSegment[];
}

export interface TranscriptRequest {
  url: string;
  lang?: string;
  prefer_manual?: boolean;
  force_refresh?: boolean;
}

export interface HistoryItem {
  video_id: string;
  title: string;
  channel: string;
  thumbnail_url: string;
  duration_seconds: number;
  language: string;
  language_name: string;
  source_type: SourceType;
  word_count: number;
  segment_count: number;
  estimated_wpm: number;
  extracted_at: string;
}

export interface HistoryResponse {
  items: HistoryItem[];
}

export interface DeleteHistoryResponse {
  deleted: boolean;
  video_id: string;
}

export interface HealthResponse {
  status: string;
}

export interface ExportOptions {
  includeTimestamps: boolean;
  includeHeader: boolean;
  hideNonSpeechTags: boolean;
}

export interface LoopRange {
  startIndex: number | null;
  endIndex: number | null;
}

export type StudioMode = "studio" | "reader";
