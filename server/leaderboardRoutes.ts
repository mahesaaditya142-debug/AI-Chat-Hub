import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { MODELS_CATALOG, findModelById } from '../shared/modelsCatalog.ts';
import type {
  AppNotificationRecord,
  ExternalScoreRecord,
  LeaderboardCategory,
  LeaderboardMethod,
  LeaderboardSort,
  LeaderboardTrendPoint,
  ModelAdminRecord,
  ModelSyncLogRecord,
  ResponseMode,
  VoteAuditSummary,
} from '../shared/types.ts';
import { getBenchmarkOverview, getLatestBenchmarkScoreMap, runInternalBenchmarkSuite } from './benchmark.ts';
import {
  getExternalScoreMap,
  recordWeeklyLeaderboardSnapshot,
  syncModelCatalogToDb,
} from './cron.ts';
import { db } from './db.ts';
import { calculateEloLeaderboard } from './elo.ts';
import {
  buildLmarenaLeaderboard,
  extractModelVersionInfo,
  syncLmarenaFromHuggingFace,
} from './lmarena.ts';
import { composePersonaSystemPrompt } from './personas/composer.ts';
import { resolveModelPersona } from './personas/profiles.ts';

const VALID_CATEGORIES = new Set<LeaderboardCategory>([
  'overall',
  'coding',
  'vision',
  'reasoning',
  'cost_efficient',
]);

function getVoteAuditSummary(): VoteAuditSummary {
  const counts = db
    .prepare(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN is_suspicious = 1 THEN 1 ELSE 0 END) as flagged,
         SUM(CASE WHEN voter_tier = 'guest' THEN 1 ELSE 0 END) as guests,
         SUM(CASE WHEN voter_tier = 'new_account' THEN 1 ELSE 0 END) as new_accounts,
         SUM(CASE WHEN voter_tier = 'established' THEN 1 ELSE 0 END) as established
       FROM vote_audit`,
    )
    .get() as {
    total: number;
    flagged: number | null;
    guests: number | null;
    new_accounts: number | null;
    established: number | null;
  };

  const recentRaw = db
    .prepare(
      `SELECT id, suspicious_reason, weight, created_at
       FROM vote_audit
       WHERE is_suspicious = 1
       ORDER BY created_at DESC
       LIMIT 10`,
    )
    .all() as Array<{
    id: string;
    suspicious_reason: string | null;
    weight: number;
    created_at: string;
  }>;

  return {
    totalAuditedVotes: counts.total ?? 0,
    flaggedVotes: counts.flagged ?? 0,
    guestVotes: counts.guests ?? 0,
    newAccountVotes: counts.new_accounts ?? 0,
    establishedVotes: counts.established ?? 0,
    recentFlags: recentRaw.map((r) => ({
      id: r.id,
      reason: r.suspicious_reason ?? 'Suspicious voting pattern',
      weight: r.weight,
      createdAt: r.created_at,
    })),
  };
}

function getWeeklyTrends(
  category: LeaderboardCategory,
  topModelIds: string[],
): { points: LeaderboardTrendPoint[]; seriesKeys: string[] } {
  const rows = db
    .prepare(
      `SELECT week_label, model_id, model_name, elo
       FROM leaderboard_snapshots
       WHERE category = ?
       ORDER BY week_label ASC`,
    )
    .all(category) as Array<{
    week_label: string;
    model_id: string;
    model_name: string;
    elo: number;
  }>;

  if (rows.length === 0) {
    return { points: [], seriesKeys: [] };
  }

  const chosenNames = new Map<string, string>();
  for (const r of rows) {
    if (topModelIds.length === 0 || topModelIds.includes(r.model_id)) {
      chosenNames.set(r.model_id, r.model_name);
    }
    if (chosenNames.size >= 5) break;
  }
  if (chosenNames.size === 0) {
    for (const r of rows) {
      chosenNames.set(r.model_id, r.model_name);
      if (chosenNames.size >= 5) break;
    }
  }

  const byWeek = new Map<string, LeaderboardTrendPoint>();
  for (const r of rows) {
    const name = chosenNames.get(r.model_id);
    if (!name) continue;
    let point = byWeek.get(r.week_label);
    if (!point) {
      point = { week: r.week_label };
      byWeek.set(r.week_label, point);
    }
    point[name] = Math.round(r.elo);
  }

  return {
    points: Array.from(byWeek.values()),
    seriesKeys: Array.from(chosenNames.values()),
  };
}

export function getEffectiveModelsWithOverrides() {
  const overridesRaw = db
    .prepare('SELECT model_id, is_enabled, fallback_model_id FROM catalog_overrides')
    .all() as Array<{
    model_id: string;
    is_enabled: number;
    fallback_model_id: string | null;
  }>;

  const overrideMap = new Map<
    string,
    { isEnabled: boolean; fallbackModelId: string | null }
  >();
  for (const o of overridesRaw) {
    overrideMap.set(o.model_id, {
      isEnabled: o.is_enabled === 1,
      fallbackModelId: o.fallback_model_id,
    });
  }

  return MODELS_CATALOG.map((m) => {
    const ov = overrideMap.get(m.id);
    if (!ov) return { ...m, isEnabled: true };
    return {
      ...m,
      isEnabled: ov.isEnabled,
      fallbackModelId: ov.fallbackModelId ?? undefined,
    };
  });
}

export function registerLeaderboardAndAdminRoutes(app: Express): void {
  // Full Leaderboard data (Default: Official LMArena Elo + optional Battle Elo / Bradley-Terry + version sort)
  app.get('/api/leaderboard', (req: Request, res: Response) => {
    const rawCat = typeof req.query.category === 'string' ? req.query.category : 'overall';
    const category: LeaderboardCategory = VALID_CATEGORIES.has(rawCat as LeaderboardCategory)
      ? (rawCat as LeaderboardCategory)
      : 'overall';

    const rawMethod = typeof req.query.method === 'string' ? req.query.method : 'lmarena';
    const method: LeaderboardMethod =
      rawMethod === 'elo' || rawMethod === 'bradley_terry' ? rawMethod : 'lmarena';

    const sortBy: LeaderboardSort = req.query.sort === 'version' ? 'version' : 'elo';
    const includeUnrated = req.query.includeUnrated === 'true';

    const rawLimit =
      typeof req.query.limit === 'string' ? Number(req.query.limit) : NaN;
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : null;

    const votesRaw = db
      .prepare('SELECT model_a_id, model_b_id, winner, weight, category FROM battle_votes')
      .all() as Array<{
      model_a_id: string;
      model_b_id: string;
      winner: 'A' | 'B' | 'tie' | 'both_bad';
      weight: number;
      category: string;
    }>;

    const votes = votesRaw.map((v) => ({
      modelAId: v.model_a_id,
      modelBId: v.model_b_id,
      winner: v.winner,
      weight: v.weight ?? 1.0,
      category: v.category ?? 'overall',
    }));

    const benchMap = getLatestBenchmarkScoreMap();
    const extMap = getExternalScoreMap(category);

    let allRankings;
    let lmarenaMeta = null;

    if (method === 'lmarena') {
      const lm = buildLmarenaLeaderboard({
        category,
        models: MODELS_CATALOG,
        sortBy,
        includeUnrated,
      });
      allRankings = lm.rankings;
      lmarenaMeta = lm.meta;
    } else {
      const computed = calculateEloLeaderboard({
        votes,
        models: MODELS_CATALOG,
        category,
        benchmarkScores: benchMap,
        externalScores: extMap,
        method,
      }).map((entry) => {
        const vInfo = extractModelVersionInfo(entry.modelName, entry.modelId);
        return {
          ...entry,
          isRated: entry.votes > 0 || entry.externalScore !== null || entry.benchmarkScore !== null,
          versionLabel: vInfo.versionLabel,
          versionScore: vInfo.versionScore,
          dateTag: vInfo.dateTag,
        };
      });

      if (sortBy === 'version') {
        computed.sort((a, b) => {
          const vDiff = (b.versionScore ?? 0) - (a.versionScore ?? 0);
          if (vDiff !== 0) return vDiff;
          const dDiff = (b.dateTag ?? 0) - (a.dateTag ?? 0);
          if (dDiff !== 0) return dDiff;
          return b.elo - a.elo;
        });
        computed.forEach((row, idx) => {
          row.rank = idx + 1;
        });
      }

      allRankings = computed;
    }

    const rankings = limit !== null ? allRankings.slice(0, limit) : allRankings;

    const topIds = allRankings.slice(0, 5).map((r) => r.modelId);
    const trends = getWeeklyTrends(category, topIds);
    const benchmarks = getBenchmarkOverview();

    const extCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM external_scores').get() as { cnt: number }
    ).cnt;
    const unreadNotifications = (
      db.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE is_read = 0').get() as {
        cnt: number;
      }
    ).cnt;

    res.json({
      category,
      method,
      sortBy,
      includeUnrated,
      lmarenaMeta,
      rankings,
      trends,
      sources: {
        battleVoteCount: votes.length,
        internalBenchmarkRuns: benchmarks.runs.length,
        externalScoreCount: extCount,
        unreadNotifications,
      },
      auditSummary: getVoteAuditSummary(),
      updatedAt: new Date().toISOString(),
    });
  });

  // External Reference Scores (ToS-conscious import / listing)
  app.get('/api/leaderboard/external', (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM external_scores ORDER BY updated_at DESC LIMIT 100')
      .all() as Array<{
      id: string;
      model_id: string;
      model_name: string;
      provider: string;
      source: string;
      category: LeaderboardCategory;
      score: number;
      elo_equivalent: number | null;
      source_url: string | null;
      tos_verified: number;
      updated_at: string;
    }>;

    const scores: ExternalScoreRecord[] = rows.map((r) => ({
      id: r.id,
      modelId: r.model_id,
      modelName: r.model_name,
      provider: r.provider,
      source: r.source,
      category: r.category,
      score: r.score,
      eloEquivalent: r.elo_equivalent,
      sourceUrl: r.source_url,
      tosVerified: r.tos_verified === 1,
      updatedAt: r.updated_at,
    }));

    res.json({ scores });
  });

  app.post('/api/leaderboard/external', (req, res) => {
    const modelId = typeof req.body?.modelId === 'string' ? req.body.modelId.trim() : '';
    const source = typeof req.body?.source === 'string' ? req.body.source.trim() : '';
    const rawCategory =
      typeof req.body?.category === 'string' ? req.body.category : 'overall';
    const category: LeaderboardCategory = VALID_CATEGORIES.has(rawCategory as LeaderboardCategory)
      ? (rawCategory as LeaderboardCategory)
      : 'overall';
    const score = Number(req.body?.score);
    const eloEquivalent =
      req.body?.eloEquivalent !== undefined && req.body?.eloEquivalent !== ''
        ? Number(req.body.eloEquivalent)
        : null;
    const sourceUrl =
      typeof req.body?.sourceUrl === 'string' ? req.body.sourceUrl.trim() : null;
    const tosVerified = Boolean(req.body?.tosVerified);

    if (!modelId || !source || !Number.isFinite(score)) {
      res.status(400).json({ error: 'modelId, source, and numeric score are required.' });
      return;
    }

    const model = findModelById(modelId);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO external_scores
        (id, model_id, model_name, provider, source, category, score, elo_equivalent, source_url, tos_verified, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      model.id,
      model.name,
      model.provider,
      source.slice(0, 80),
      category,
      score,
      eloEquivalent !== null && Number.isFinite(eloEquivalent) ? eloEquivalent : null,
      sourceUrl,
      tosVerified ? 1 : 0,
      now,
    );

    res.status(201).json({
      score: {
        id,
        modelId: model.id,
        modelName: model.name,
        provider: model.provider,
        source,
        category,
        score,
        eloEquivalent,
        sourceUrl,
        tosVerified,
        updatedAt: now,
      },
    });
  });

  // Internal Benchmark Suite
  app.get('/api/benchmarks', (_req, res) => {
    res.json(getBenchmarkOverview());
  });

  app.post('/api/benchmarks/run', async (req, res) => {
    const modelIds = Array.isArray(req.body?.modelIds)
      ? req.body.modelIds.filter((x: unknown): x is string => typeof x === 'string')
      : undefined;
    try {
      const run = await runInternalBenchmarkSuite(modelIds);
      recordWeeklyLeaderboardSnapshot();
      res.json({ run, ...getBenchmarkOverview() });
    } catch (err) {
      res.status(409).json({
        error: err instanceof Error ? err.message : 'Benchmark failed.',
      });
    }
  });

  // Admin: Model Management & Fallback Overrides
  app.get('/api/admin/models', (req, res) => {
    const q = typeof req.query.query === 'string' ? req.query.query.trim().toLowerCase() : '';
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 60));

    const overridesRaw = db
      .prepare('SELECT model_id, is_enabled, fallback_model_id, updated_at FROM catalog_overrides')
      .all() as Array<{
      model_id: string;
      is_enabled: number;
      fallback_model_id: string | null;
      updated_at: string;
    }>;

    const overrideMap = new Map(overridesRaw.map((o) => [o.model_id, o]));

    const filtered = MODELS_CATALOG.filter((m) => {
      if (!q) return true;
      return `${m.name} ${m.id} ${m.provider} ${m.category ?? ''}`
        .toLowerCase()
        .includes(q);
    });

    const models: ModelAdminRecord[] = filtered.slice(0, limit).map((m) => {
      const ov = overrideMap.get(m.id);
      return {
        id: m.id,
        name: m.name,
        provider: m.provider,
        category: m.category,
        generation: m.generation,
        contextK: m.contextK,
        maxOutputTokens: m.maxOutputTokens,
        inputPricePerM: m.inputPricePerM,
        outputPricePerM: m.outputPricePerM,
        status: m.status,
        isEnabled: ov ? ov.is_enabled === 1 : m.status === 'Active',
        fallbackModelId: ov?.fallback_model_id ?? null,
        updatedAt: ov?.updated_at ?? null,
      };
    });

    res.json({ total: filtered.length, models });
  });

  app.patch('/api/admin/models/:id(*)', (req, res) => {
    const modelId = req.params.id;
    const model = MODELS_CATALOG.find((m) => m.id === modelId);
    if (!model) {
      res.status(404).json({ error: 'Model not found in catalog.' });
      return;
    }

    const existing = db
      .prepare('SELECT is_enabled, fallback_model_id, admin_note FROM catalog_overrides WHERE model_id = ?')
      .get(modelId) as
      | { is_enabled: number; fallback_model_id: string | null; admin_note: string | null }
      | undefined;

    const isEnabled =
      typeof req.body?.isEnabled === 'boolean'
        ? req.body.isEnabled
        : existing
          ? existing.is_enabled === 1
          : model.status === 'Active';

    const fallbackModelId =
      typeof req.body?.fallbackModelId === 'string'
        ? req.body.fallbackModelId.trim() || null
        : req.body?.fallbackModelId === null
          ? null
          : existing?.fallback_model_id ?? null;

    const adminNote =
      typeof req.body?.adminNote === 'string'
        ? req.body.adminNote.slice(0, 240)
        : existing?.admin_note ?? null;

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO catalog_overrides (model_id, is_enabled, fallback_model_id, admin_note, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(model_id) DO UPDATE SET
         is_enabled = excluded.is_enabled,
         fallback_model_id = excluded.fallback_model_id,
         admin_note = excluded.admin_note,
         updated_at = excluded.updated_at`,
    ).run(modelId, isEnabled ? 1 : 0, fallbackModelId, adminNote, now);

    res.json({
      modelId,
      isEnabled,
      fallbackModelId,
      updatedAt: now,
    });
  });

  // Admin: Cron Sync Logs & Triggers
  app.get('/api/admin/sync-logs', (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM catalog_sync_logs ORDER BY created_at DESC LIMIT 20')
      .all() as Array<{
      id: string;
      trigger_type: 'cron' | 'manual' | 'startup';
      status: 'success' | 'warning' | 'error';
      added_count: number;
      updated_count: number;
      deprecated_count: number;
      summary: string;
      created_at: string;
    }>;

    const logs: ModelSyncLogRecord[] = rows.map((r) => ({
      id: r.id,
      triggerType: r.trigger_type,
      status: r.status,
      addedCount: r.added_count,
      updatedCount: r.updated_count,
      deprecatedCount: r.deprecated_count,
      summary: r.summary,
      createdAt: r.created_at,
    }));

    res.json({ logs });
  });

  app.post('/api/admin/sync', (_req, res) => {
    const log = syncModelCatalogToDb('manual');
    res.json({ log });
  });

  app.post('/api/admin/snapshot', (_req, res) => {
    const result = recordWeeklyLeaderboardSnapshot();
    res.json(result);
  });

  app.post('/api/admin/sync-lmarena', async (_req, res) => {
    try {
      const result = await syncLmarenaFromHuggingFace(MODELS_CATALOG);
      recordWeeklyLeaderboardSnapshot();
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to sync LMArena dataset.',
      });
    }
  });

  // Notifications
  app.get('/api/notifications', (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 25')
      .all() as Array<{
      id: string;
      type: 'model_update' | 'benchmark' | 'audit';
      title: string;
      message: string;
      is_read: number;
      created_at: string;
    }>;

    const notifications: AppNotificationRecord[] = rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      message: r.message,
      isRead: r.is_read === 1,
      createdAt: r.created_at,
    }));

    res.json({
      notifications,
      unreadCount: notifications.filter((n) => !n.isRead).length,
    });
  });

  app.post('/api/notifications/read-all', (_req, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE is_read = 0').run();
    res.json({ ok: true });
  });

  // Persona & Mode Prompt Inspector
  app.get('/api/personas', (req, res) => {
    const modelId = typeof req.query.modelId === 'string' ? req.query.modelId : undefined;
    const rawMode = typeof req.query.mode === 'string' ? req.query.mode : 'Fast';
    const responseMode: ResponseMode =
      rawMode === 'Thinking' || rawMode === 'Reasoning' ? rawMode : 'Fast';
    const model = findModelById(modelId);
    const persona = resolveModelPersona(model);
    const composedPrompt = composePersonaSystemPrompt({
      model,
      responseMode,
    });

    res.json({
      model: {
        id: model.id,
        name: model.name,
        provider: model.provider,
        category: model.category,
      },
      responseMode,
      persona,
      composedPrompt,
    });
  });
}
