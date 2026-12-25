import crypto from 'node:crypto';
import { MODELS_CATALOG } from '../shared/modelsCatalog.ts';
import type {
  AIModelInfo,
  LeaderboardCategory,
  ModelSyncLogRecord,
} from '../shared/types.ts';
import { getLatestBenchmarkScoreMap, runInternalBenchmarkSuite } from './benchmark.ts';
import { db } from './db.ts';
import { calculateEloLeaderboard } from './elo.ts';
import {
  buildLmarenaLeaderboard,
  seedLmarenaExternalScoresIfNeeded,
  syncLmarenaFromHuggingFace,
} from './lmarena.ts';

function computeModelFingerprint(model: AIModelInfo): string {
  return crypto
    .createHash('sha1')
    .update(
      JSON.stringify({
        name: model.name,
        provider: model.provider,
        generation: model.generation ?? '',
        contextK: model.contextK,
        maxOutputTokens: model.maxOutputTokens ?? 0,
        inputPricePerM: model.inputPricePerM,
        outputPricePerM: model.outputPricePerM,
        status: model.status,
        capabilities: model.capabilities,
      }),
    )
    .digest('hex')
    .slice(0, 16);
}

export function getIsoWeekLabel(date: Date = new Date()): string {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((target.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function findFallbackCandidate(deprecatedModel: AIModelInfo): string | null {
  const sameProvider = MODELS_CATALOG.find(
    (m) =>
      m.id !== deprecatedModel.id &&
      m.provider === deprecatedModel.provider &&
      m.status === 'Active' &&
      !m.id.includes(':'),
  );
  if (sameProvider) return sameProvider.id;
  return 'google/gemini-3-flash-preview';
}

export function syncModelCatalogToDb(
  triggerType: 'cron' | 'manual' | 'startup' = 'manual',
): ModelSyncLogRecord {
  const now = new Date().toISOString();
  const existingRows = db
    .prepare('SELECT id, fingerprint, status FROM catalog_models_state')
    .all() as Array<{ id: string; fingerprint: string; status: string }>;

  const existingMap = new Map<string, { fingerprint: string; status: string }>();
  for (const r of existingRows) {
    existingMap.set(r.id, { fingerprint: r.fingerprint, status: r.status });
  }

  let addedCount = 0;
  let updatedCount = 0;
  let deprecatedCount = 0;

  const upsertState = db.prepare(
    `INSERT INTO catalog_models_state
      (id, name, provider, version_tag, description, slogan, context_k, max_output_tokens,
       input_price_per_m, output_price_per_m, capabilities_json, status, fingerprint, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       provider = excluded.provider,
       version_tag = excluded.version_tag,
       description = excluded.description,
       slogan = excluded.slogan,
       context_k = excluded.context_k,
       max_output_tokens = excluded.max_output_tokens,
       input_price_per_m = excluded.input_price_per_m,
       output_price_per_m = excluded.output_price_per_m,
       capabilities_json = excluded.capabilities_json,
       status = excluded.status,
       fingerprint = excluded.fingerprint,
       updated_at = excluded.updated_at`,
  );

  const upsertFallback = db.prepare(
    `INSERT OR IGNORE INTO catalog_overrides (model_id, is_enabled, fallback_model_id, admin_note, updated_at)
     VALUES (?, 0, ?, 'Auto-assigned fallback for inactive model', ?)`,
  );

  const currentIds = new Set<string>();

  db.exec('BEGIN');
  try {
    for (const model of MODELS_CATALOG) {
      currentIds.add(model.id);
      const fp = computeModelFingerprint(model);
      const prev = existingMap.get(model.id);

      if (!prev) {
        addedCount += 1;
      } else if (prev.fingerprint !== fp) {
        updatedCount += 1;
      }

      if (!prev || prev.fingerprint !== fp) {
        upsertState.run(
          model.id,
          model.name,
          model.provider,
          model.generation ?? model.category ?? null,
          model.description,
          model.slogan ?? null,
          model.contextK,
          model.maxOutputTokens ?? null,
          model.inputPricePerM,
          model.outputPricePerM,
          JSON.stringify(model.capabilities),
          model.status,
          fp,
          now,
        );
      }

      if (model.status === 'Inactive') {
        const fb = findFallbackCandidate(model);
        upsertFallback.run(model.id, fb, now);
      }
    }

    for (const prev of existingRows) {
      if (!currentIds.has(prev.id) && prev.status !== 'Inactive') {
        deprecatedCount += 1;
        db.prepare(
          `UPDATE catalog_models_state SET status = 'Inactive', updated_at = ? WHERE id = ?`,
        ).run(now, prev.id);
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const summary =
    addedCount === 0 && updatedCount === 0 && deprecatedCount === 0
      ? `Catalog verified (${MODELS_CATALOG.length} models up to date).`
      : `Synced ${MODELS_CATALOG.length} models: +${addedCount} added, ${updatedCount} updated, ${deprecatedCount} deprecated.`;

  const logId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO catalog_sync_logs
      (id, trigger_type, status, added_count, updated_count, deprecated_count, summary, created_at)
     VALUES (?, ?, 'success', ?, ?, ?, ?, ?)`,
  ).run(logId, triggerType, addedCount, updatedCount, deprecatedCount, summary, now);

  if (addedCount > 0 || updatedCount > 0 || deprecatedCount > 0) {
    db.prepare(
      `INSERT INTO notifications (id, type, title, message, is_read, created_at)
       VALUES (?, 'model_update', ?, ?, 0, ?)`,
    ).run(
      crypto.randomUUID(),
      triggerType === 'startup' ? 'Catalog Initialized' : 'Model Catalog Updated',
      summary,
      now,
    );
  }

  return {
    id: logId,
    triggerType,
    status: 'success',
    addedCount,
    updatedCount,
    deprecatedCount,
    summary,
    createdAt: now,
  };
}

export function getExternalScoreMap(
  category: LeaderboardCategory,
): Record<string, number> {
  const rows = db
    .prepare(
      `SELECT model_id, elo_equivalent, score, category FROM external_scores`,
    )
    .all() as Array<{
    model_id: string;
    elo_equivalent: number | null;
    score: number;
    category: string;
  }>;

  const map: Record<string, number> = {};
  for (const r of rows) {
    if (category === 'overall' || r.category === category) {
      map[r.model_id] = r.elo_equivalent ?? Math.round(1000 + r.score * 4);
    }
  }
  return map;
}

export function recordWeeklyLeaderboardSnapshot(): {
  weekLabel: string;
  rowsSaved: number;
} {
  const weekLabel = getIsoWeekLabel();
  const now = new Date().toISOString();

  const votesRaw = db
    .prepare(
      `SELECT model_a_id, model_b_id, winner, weight, category FROM battle_votes`,
    )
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
  const categories: LeaderboardCategory[] = [
    'overall',
    'coding',
    'vision',
    'reasoning',
    'cost_efficient',
  ];

  let rowsSaved = 0;
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM leaderboard_snapshots WHERE week_label = ?').run(weekLabel);
    const insertStmt = db.prepare(
      `INSERT INTO leaderboard_snapshots
        (id, week_label, category, model_id, model_name, provider, elo, votes, ci, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const updateEloStmt = db.prepare(
      `UPDATE catalog_models_state SET elo = ?, updated_at = ? WHERE id = ?`,
    );

    for (const cat of categories) {
      const extMap = getExternalScoreMap(cat);
      const lmarenaBoard = buildLmarenaLeaderboard({
        category: cat,
        models: MODELS_CATALOG,
        sortBy: 'elo',
        includeUnrated: false,
      });

      const btFallback = calculateEloLeaderboard({
        votes,
        models: MODELS_CATALOG,
        category: cat,
        benchmarkScores: benchMap,
        externalScores: extMap,
        method: 'bradley_terry',
      });

      if (cat === 'overall') {
        for (const entry of btFallback) {
          updateEloStmt.run(entry.elo, now, entry.modelId);
        }
        // Real LMArena Elo takes precedence for matched models in catalog_models_state.elo
        const bestLmarenaById = new Map<string, number>();
        for (const entry of lmarenaBoard.rankings) {
          const cleanId = entry.modelId.split('::lmarena::')[0];
          if (!bestLmarenaById.has(cleanId) || entry.elo > (bestLmarenaById.get(cleanId) ?? 0)) {
            bestLmarenaById.set(cleanId, entry.elo);
          }
        }
        for (const [modelId, elo] of bestLmarenaById.entries()) {
          updateEloStmt.run(elo, now, modelId);
        }
      }

      const leaderboard =
        lmarenaBoard.rankings.length > 0
          ? lmarenaBoard.rankings.slice(0, 15)
          : btFallback.slice(0, 15);

      for (const entry of leaderboard) {
        insertStmt.run(
          crypto.randomUUID(),
          weekLabel,
          cat,
          entry.modelId,
          entry.modelName,
          entry.provider,
          entry.elo,
          entry.votes,
          entry.confidenceInterval,
          now,
        );
        rowsSaved += 1;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { weekLabel, rowsSaved };
}

let schedulerStarted = false;

export function startCronScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  // Initial startup sync (fast, idempotent)
  try {
    syncModelCatalogToDb('startup');
    seedLmarenaExternalScoresIfNeeded(MODELS_CATALOG);
    const existingSnapshots = db
      .prepare('SELECT COUNT(*) as cnt FROM leaderboard_snapshots')
      .get() as { cnt: number };
    if (existingSnapshots.cnt === 0) {
      recordWeeklyLeaderboardSnapshot();
    }
  } catch (err) {
    console.error('[cron] startup sync error:', err);
  }

  // Hourly catalog sync to detect new/updated/deprecated provider models
  const hourlySyncTimer = setInterval(() => {
    try {
      syncModelCatalogToDb('cron');
    } catch (err) {
      console.error('[cron] hourly catalog sync error:', err);
    }
  }, 60 * 60 * 1000);
  hourlySyncTimer.unref();

  // Nightly live LMArena Elo sync + Bradley-Terry batch recalculation + weekly trend snapshot
  const nightlySnapshotTimer = setInterval(() => {
    void syncLmarenaFromHuggingFace(MODELS_CATALOG)
      .catch((err) => {
        console.error('[cron] nightly LMArena sync error:', err);
      })
      .finally(() => {
        try {
          recordWeeklyLeaderboardSnapshot();
        } catch (err) {
          console.error('[cron] nightly snapshot error:', err);
        }
      });
  }, 24 * 60 * 60 * 1000);
  nightlySnapshotTimer.unref();

  // Weekly small-sample internal benchmark runner (MMLU / GSM8K / HumanEval subsets)
  const weeklyBenchmarkTimer = setInterval(() => {
    void runInternalBenchmarkSuite()
      .then(() => {
        recordWeeklyLeaderboardSnapshot();
      })
      .catch((err) => {
        console.error('[cron] weekly benchmark error:', err);
      });
  }, 7 * 24 * 60 * 60 * 1000);
  weeklyBenchmarkTimer.unref();
}
