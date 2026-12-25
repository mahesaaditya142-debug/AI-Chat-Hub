export type ResponseMode = 'Fast' | 'Thinking' | 'Reasoning';

export type ModelCapability = 'Vision' | 'Thinking' | 'Reasoning' | 'Audio' | 'Code';

export type ModelStatus = 'Active' | 'Inactive';

export type LeaderboardCategory =
  | 'overall'
  | 'coding'
  | 'vision'
  | 'reasoning'
  | 'cost_efficient';

export type GeminiRuntimeModel =
  | 'gemini-4-hydrogen'
  | 'gemini-3.5-flash-lite'
  | 'gemini-4-neon'
  | 'gemini-4-carbon';

export interface AIModelInfo {
  id: string;
  name: string;
  provider: string;
  description: string;
  slogan?: string;
  category?: string;
  generation?: string;
  contextK: number;
  maxOutputTokens?: number;
  inputPricePerM: number;
  outputPricePerM: number;
  status: ModelStatus;
  capabilities: ModelCapability[];
  responseMode: ResponseMode;
  runtimeModel: GeminiRuntimeModel;
  personaStyle: string;
  fallbackModelId?: string;
  isEnabled?: boolean;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'video' | 'audio' | 'document';
  sizeBytes: number;
  dataBase64: string;
}

export interface SourceCitation {
  url: string;
  title?: string;
}

export interface MessageMediaItem {
  id?: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'video' | 'audio' | 'document';
  url?: string;
}

export interface ChatMessageRecord {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  slot: 'main' | 'modelA' | 'modelB';
  modelId?: string;
  modelName?: string;
  content: string;
  thinkingSummary?: string;
  citations?: SourceCitation[];
  attachments?: MessageMediaItem[];
  media?: MessageMediaItem[];
  createdAt: string;
}

export type ConversationMode = 'chat' | 'battle' | 'compare';

export interface ConversationRecord {
  id: string;
  mode: ConversationMode;
  title: string;
  modelId: string;
  secondaryModelId?: string;
  battleVote?: 'A' | 'B' | 'tie' | 'both_bad' | null;
  battleRevealed?: boolean;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
}

export interface UserSettings {
  defaultModelId: string;
  defaultResponseMode: ResponseMode;
  defaultSystemPrompt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface BattleStatsEntry {
  modelId: string;
  modelName: string;
  provider: string;
  wins: number;
  losses: number;
  ties: number;
  total: number;
  winRate: number;
}

export type LeaderboardMethod = 'lmarena' | 'elo' | 'bradley_terry';

export type LeaderboardSort = 'elo' | 'version';

export interface LeaderboardEntry {
  rank: number;
  modelId: string;
  modelName: string;
  provider: string;
  category?: string;
  elo: number;
  votes: number;
  weightedVotes: number;
  confidenceInterval: number;
  wins: number;
  losses: number;
  ties: number;
  winRate: number;
  benchmarkScore?: number | null;
  externalScore?: number | null;
  inputPricePerM: number;
  outputPricePerM: number;
  isRated?: boolean;
  isOfficialLmarena?: boolean;
  officialRank?: number | null;
  versionLabel?: string;
  versionScore?: number;
  dateTag?: number;
  publishDate?: string;
  license?: string;
  catalogMatched?: boolean;
}

export interface LeaderboardTrendPoint {
  week: string;
  [modelKey: string]: string | number;
}

export interface ExternalScoreRecord {
  id: string;
  modelId: string;
  modelName: string;
  provider: string;
  source: string;
  category: LeaderboardCategory;
  score: number;
  eloEquivalent?: number | null;
  sourceUrl?: string | null;
  tosVerified: boolean;
  updatedAt: string;
}

export interface BenchmarkRunRecord {
  id: string;
  dataset: string;
  status: string;
  modelsTested: number;
  startedAt: string;
  completedAt?: string | null;
  summary?: string;
}

export interface BenchmarkScoreRecord {
  id: string;
  runId: string;
  modelId: string;
  modelName: string;
  dataset: string;
  score: number;
  passed: number;
  total: number;
  latencyMs: number;
  createdAt: string;
}

export interface ModelSyncLogRecord {
  id: string;
  triggerType: 'cron' | 'manual' | 'startup';
  status: 'success' | 'warning' | 'error';
  addedCount: number;
  updatedCount: number;
  deprecatedCount: number;
  summary: string;
  createdAt: string;
}

export interface AppNotificationRecord {
  id: string;
  type: 'model_update' | 'benchmark' | 'audit';
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface VoteAuditSummary {
  totalAuditedVotes: number;
  flaggedVotes: number;
  guestVotes: number;
  newAccountVotes: number;
  establishedVotes: number;
  recentFlags: Array<{
    id: string;
    reason: string;
    weight: number;
    createdAt: string;
  }>;
}

export interface ModelAdminRecord {
  id: string;
  name: string;
  provider: string;
  category?: string;
  generation?: string;
  contextK: number;
  maxOutputTokens?: number;
  inputPricePerM: number;
  outputPricePerM: number;
  status: ModelStatus;
  isEnabled: boolean;
  fallbackModelId: string | null;
  updatedAt?: string | null;
}

export interface ModelPersonaProfile {
  id: string;
  label: string;
  sourceFile?: string;
  corePersonality: string;
  valueAlignment: string;
  writingStyleAndTone: string;
  emojiPolicy: string;
  markdownFormatting: string;
  reasoningSignature: string;
  safetyAndRefusal: string;
  humorStyle: string;
  verbosityLevel: 'low' | 'medium' | 'high';
  typicalResponseStructure: string;
  fewShotExample: string;
  modeFewShots?: Partial<Record<ResponseMode, string>>;
}
