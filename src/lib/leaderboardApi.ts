import type {
  AppNotificationRecord,
  BenchmarkRunRecord,
  BenchmarkScoreRecord,
  ExternalScoreRecord,
  LeaderboardCategory,
  LeaderboardEntry,
  LeaderboardTrendPoint,
  ModelAdminRecord,
  ModelPersonaProfile,
  ModelSyncLogRecord,
  ResponseMode,
  VoteAuditSummary,
} from '../../shared/types.ts';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof (data as { error?: string }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`,
    );
  }
  return data as T;
}

export type { LeaderboardMethod, LeaderboardSort } from '../../shared/types.ts';

export interface LmarenaMeta {
  source: string;
  license: string;
  sourceUrl: string;
  publishDate: string;
  fetchedAt: string;
  totalLmarenaModels: number;
  matchedCount: number;
}

export interface LeaderboardResponse {
  category: LeaderboardCategory;
  method: 'lmarena' | 'elo' | 'bradley_terry';
  sortBy: 'elo' | 'version';
  includeUnrated: boolean;
  lmarenaMeta: LmarenaMeta | null;
  rankings: LeaderboardEntry[];
  trends: {
    points: LeaderboardTrendPoint[];
    seriesKeys: string[];
  };
  sources: {
    battleVoteCount: number;
    internalBenchmarkRuns: number;
    externalScoreCount: number;
    unreadNotifications: number;
  };
  auditSummary: VoteAuditSummary;
  updatedAt: string;
}

export function fetchLeaderboard(
  category: LeaderboardCategory,
  method: 'lmarena' | 'elo' | 'bradley_terry' = 'lmarena',
  sortBy: 'elo' | 'version' = 'elo',
  includeUnrated = false,
): Promise<LeaderboardResponse> {
  const qs = new URLSearchParams({
    category,
    method,
    sort: sortBy,
    includeUnrated: includeUnrated ? 'true' : 'false',
  });
  return fetchJson<LeaderboardResponse>(`/api/leaderboard?${qs.toString()}`);
}

export function fetchExternalScores(): Promise<{ scores: ExternalScoreRecord[] }> {
  return fetchJson<{ scores: ExternalScoreRecord[] }>('/api/leaderboard/external');
}

export function addExternalScore(payload: {
  modelId: string;
  source: string;
  category: LeaderboardCategory;
  score: number;
  eloEquivalent?: number;
  sourceUrl?: string;
  tosVerified: boolean;
}): Promise<{ score: ExternalScoreRecord }> {
  return fetchJson('/api/leaderboard/external', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchBenchmarks(): Promise<{
  runs: BenchmarkRunRecord[];
  latestScores: BenchmarkScoreRecord[];
}> {
  return fetchJson('/api/benchmarks');
}

export function triggerBenchmarkRun(modelIds?: string[]): Promise<{
  run: BenchmarkRunRecord;
  runs: BenchmarkRunRecord[];
  latestScores: BenchmarkScoreRecord[];
}> {
  return fetchJson('/api/benchmarks/run', {
    method: 'POST',
    body: JSON.stringify({ modelIds }),
  });
}

export function fetchAdminModels(query: string): Promise<{
  total: number;
  models: ModelAdminRecord[];
}> {
  return fetchJson(
    `/api/admin/models?query=${encodeURIComponent(query)}&limit=40`,
  );
}

export function updateAdminModel(
  modelId: string,
  patch: { isEnabled?: boolean; fallbackModelId?: string | null },
): Promise<{
  modelId: string;
  isEnabled: boolean;
  fallbackModelId: string | null;
}> {
  return fetchJson(`/api/admin/models/${encodeURIComponent(modelId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function fetchSyncLogs(): Promise<{ logs: ModelSyncLogRecord[] }> {
  return fetchJson('/api/admin/sync-logs');
}

export function triggerCatalogSync(): Promise<{ log: ModelSyncLogRecord }> {
  return fetchJson('/api/admin/sync', { method: 'POST' });
}

export function triggerWeeklySnapshot(): Promise<{ weekLabel: string; rowsSaved: number }> {
  return fetchJson('/api/admin/snapshot', { method: 'POST' });
}

export function triggerLmarenaSync(): Promise<{
  publishDate: string;
  overallCount: number;
  codingCount: number;
  visionCount: number;
  reasoningCount: number;
  dbRowsSaved: number;
}> {
  return fetchJson('/api/admin/sync-lmarena', { method: 'POST' });
}

export function fetchNotifications(): Promise<{
  notifications: AppNotificationRecord[];
  unreadCount: number;
}> {
  return fetchJson('/api/notifications');
}

export function markAllNotificationsRead(): Promise<{ ok: boolean }> {
  return fetchJson('/api/notifications/read-all', { method: 'POST' });
}

export function fetchPersonaPreview(
  modelId: string,
  mode: ResponseMode,
): Promise<{
  model: { id: string; name: string; provider: string; category?: string };
  responseMode: ResponseMode;
  persona: ModelPersonaProfile;
  composedPrompt: string;
}> {
  return fetchJson(
    `/api/personas?modelId=${encodeURIComponent(modelId)}&mode=${encodeURIComponent(mode)}`,
  );
}
