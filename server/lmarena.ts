import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AIModelInfo,
  LeaderboardCategory,
  LeaderboardEntry,
  LeaderboardSort,
} from '../shared/types.ts';
import { db } from './db.ts';

export interface LmarenaSnapshotRow {
  rank: number;
  modelName: string;
  organization: string;
  license: string;
  rating: number;
  ratingLower: number;
  ratingUpper: number;
  elo: number;
  ci: number;
  votes: number;
  publishDate: string;
}

export interface LmarenaSnapshotFile {
  source: string;
  license: string;
  sourceUrl: string;
  fetchedAt: string;
  publishDate: string;
  categories: {
    overall: LmarenaSnapshotRow[];
    coding: LmarenaSnapshotRow[];
    vision: LmarenaSnapshotRow[];
    reasoning: LmarenaSnapshotRow[];
    webdev?: LmarenaSnapshotRow[];
  };
}

export interface ModelVersionInfo {
  versionLabel: string;
  versionScore: number;
  dateTag: number;
}

const SNAPSHOT_PATH = path.resolve(process.cwd(), 'server/data/lmarenaSnapshot.json');

const PROVIDER_NORMALIZE: Record<string, string> = {
  openai: 'openai',
  google: 'google',
  anthropic: 'anthropic',
  meta: 'meta-llama',
  'meta-llama': 'meta-llama',
  xai: 'x-ai',
  'x-ai': 'x-ai',
  alibaba: 'qwen',
  qwen: 'qwen',
  deepseek: 'deepseek',
  mistral: 'mistralai',
  mistralai: 'mistralai',
  moonshot: 'moonshotai',
  moonshotai: 'moonshotai',
  xiaomi: 'xiaomi',
  amazon: 'amazon',
  bytedance: 'bytedance',
  nvidia: 'nvidia',
  baidu: 'baidu',
  zhipu: 'z-ai',
  'z.ai': 'z-ai',
  'z-ai': 'z-ai',
  minimax: 'minimax',
  stepfun: 'stepfun',
  cohere: 'cohere',
  microsoft: 'microsoft',
};

let cachedSnapshot: LmarenaSnapshotFile | null = null;

export function clearLmarenaCache(): void {
  cachedSnapshot = null;
}

export function loadLmarenaSnapshot(): LmarenaSnapshotFile {
  if (cachedSnapshot) return cachedSnapshot;
  if (!fs.existsSync(SNAPSHOT_PATH)) {
    cachedSnapshot = {
      source: 'lmarena-ai/leaderboard-dataset',
      license: 'CC-BY-4.0',
      sourceUrl: 'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset',
      fetchedAt: '',
      publishDate: '',
      categories: { overall: [], coding: [], vision: [], reasoning: [], webdev: [] },
    };
    return cachedSnapshot;
  }
  const raw = fs.readFileSync(SNAPSHOT_PATH, 'utf8');
  cachedSnapshot = JSON.parse(raw) as LmarenaSnapshotFile;
  return cachedSnapshot;
}

export function normalizeModelExact(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[-_./]+/g, ' ')
    .replace(/[^a-z0-9() ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeModelBase(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[-_./]+/g, ' ')
    .replace(/\b(preview|beta|experimental|latest|chat|instruct|nvfp4|high|xhigh|max|medium|low|minimal|fast|nitro|thinking|reasoning|multi agent)\b/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts a deterministic version tuple & readable label for sorting models
 * by their latest version update (e.g. GPT-6.3 -> 6.3, Claude Fable 5.2 -> 5.2,
 * Gemini 4 Carbon -> 4.0, DeepSeek V4.1 Flash 1214 -> 4.1 / dateTag 1214).
 */
export function extractModelVersionInfo(
  modelName: string,
  modelId = '',
): ModelVersionInfo {
  const combined = `${modelName} ${modelId}`;

  // Capture trailing date stamps like 20260813, 26-02-10, 1214, 0309, 2502
  let dateTag = 0;
  const isoDate = combined.match(/\b(202[4-9])[-_]?([01]\d)[-_]?([0-3]\d)\b/);
  if (isoDate) {
    dateTag = Number(`${isoDate[1]}${isoDate[2]}${isoDate[3]}`);
  } else {
    const shortYyMmDd = combined.match(/\b(2[4-9])[-_](0[1-9]|1[0-2])[-_](0[1-9]|[12]\d|3[01])\b/);
    if (shortYyMmDd) {
      dateTag = Number(`20${shortYyMmDd[1]}${shortYyMmDd[2]}${shortYyMmDd[3]}`);
    } else {
      const mmdd = modelName.match(/\b(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\b/) ||
        modelId.match(/-(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\b/);
      if (mmdd) {
        dateTag = Number(`2026${mmdd[1]}${mmdd[2]}`);
      } else {
        const yymm = modelName.match(/\b(2[4-6])(0[1-9]|1[0-2])\b/);
        if (yymm) {
          dateTag = Number(`20${yymm[1]}${yymm[2]}01`);
        }
      }
    }
  }

  // Strip parenthetical effort notes & size tokens (like 550B, 70B, 8x22B, A55B) before extracting version
  const cleaned = modelName
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b\d+x\d+[bBmM]\b/g, ' ')
    .replace(/\b[aA]?\d+(\.\d+)?[bBmMkK]\b/g, ' ')
    .replace(/\b20\d{2,6}\b/g, ' ')
    .replace(/\b\d{4}\b/g, ' ')
    .trim();

  // Match decimal versions first (handles letter prefixes like M2.7, K2.6, V4.1, Qwen3.8 cleanly)
  const verMatch =
    cleaned.match(/(?:^|[^\d.])(\d+\.\d+)(?=$|[^\d.])/) ||
    cleaned.match(/\b(?:gpt|claude|gemini|grok|qwen|deepseek|llama|mistral|kimi|muse|ernie|step|mimo|nova|seed|phi|o|r|v|m|k)[-_\s]*(\d+)(?=$|[^\d.])/i) ||
    cleaned.match(/(?:^|[^\d.])(\d+)(?=$|[^\d.])/);

  if (verMatch) {
    const numStr = verMatch[1];
    const parts = numStr.split('.');
    const major = Number(parts[0]);
    const minorRaw = parts[1] ? Number(parts[1].slice(0, 2)) : 0;
    const minor = Number.isFinite(minorRaw) ? minorRaw : 0;
    if (Number.isFinite(major) && major > 0 && major <= 20) {
      const normalizedMinor = parts[1] && parts[1].length === 1 ? minor * 10 : minor;
      const versionScore = major + normalizedMinor / 100;
      const label = parts[1] ? `v${major}.${parts[1]}` : `v${major}`;
      return {
        versionLabel: label,
        versionScore,
        dateTag,
      };
    }
  }

  return {
    versionLabel: dateTag > 0 ? String(dateTag).slice(0, 6) : '—',
    versionScore: 0,
    dateTag,
  };
}

function buildCatalogIndexes(models: AIModelInfo[]) {
  const byExactName = new Map<string, AIModelInfo>();
  const byBaseName = new Map<string, AIModelInfo[]>();
  const byCleanBase = new Map<string, AIModelInfo[]>();

  for (const m of models) {
    const exact = normalizeModelExact(m.name);
    if (!byExactName.has(exact) || !m.id.includes(':')) {
      byExactName.set(exact, m);
    }

    const noParen = normalizeModelExact(m.name.replace(/\([^)]*\)/g, ' '));
    if (!byBaseName.has(noParen)) byBaseName.set(noParen, []);
    byBaseName.get(noParen)!.push(m);

    const clean = normalizeModelBase(m.name);
    if (clean) {
      if (!byCleanBase.has(clean)) byCleanBase.set(clean, []);
      byCleanBase.get(clean)!.push(m);
    }
  }

  return { byExactName, byBaseName, byCleanBase };
}

function pickPreferredCatalogModel(candidates: AIModelInfo[], rowName: string, org: string): AIModelInfo | null {
  if (candidates.length === 0) return null;
  const wantThinking = /\b(thinking|reasoning|high|xhigh|max)\b/i.test(rowName);
  const wantFast = /\b(fast|nitro|flash|mini|minimal)\b/i.test(rowName);
  const normOrg = PROVIDER_NORMALIZE[org.toLowerCase()] ?? org.toLowerCase();

  const orgFiltered = candidates.filter((m) => m.provider.toLowerCase() === normOrg);
  const pool = orgFiltered.length > 0 ? orgFiltered : candidates;

  if (wantThinking) {
    const t = pool.find((m) => m.id.endsWith(':thinking') || m.id.endsWith(':reasoning'));
    if (t && /\((thinking|reasoning)\)/i.test(rowName)) return t;
  }
  if (wantFast) {
    const f = pool.find((m) => m.id.endsWith(':nitro'));
    if (f && /\((fast|nitro)\)/i.test(rowName)) return f;
  }

  return (
    pool.find((m) => !m.id.includes(':') && !m.id.startsWith('~')) ??
    pool.find((m) => !m.id.startsWith('~')) ??
    pool[0]
  );
}

export function matchCatalogModelForLmarenaRow(
  rowName: string,
  org: string,
  indexes: ReturnType<typeof buildCatalogIndexes>,
): AIModelInfo | null {
  const exact = indexes.byExactName.get(normalizeModelExact(rowName));
  if (exact) return exact;

  const noParen = indexes.byBaseName.get(normalizeModelExact(rowName.replace(/\([^)]*\)/g, ' ')));
  if (noParen && noParen.length > 0) {
    const picked = pickPreferredCatalogModel(noParen, rowName, org);
    if (picked) return picked;
  }

  const cleanKey = normalizeModelBase(rowName);
  if (cleanKey) {
    const cleanMatches = indexes.byCleanBase.get(cleanKey);
    if (cleanMatches && cleanMatches.length > 0) {
      return pickPreferredCatalogModel(cleanMatches, rowName, org);
    }

    // Try normalizing trailing .20 -> .2 (e.g. Grok 4.20 -> Grok 4.2)
    const trimmedZero = cleanKey.replace(/(\d) (\d)0\b/g, '$1 $2');
    if (trimmedZero !== cleanKey) {
      const m2 = indexes.byCleanBase.get(trimmedZero);
      if (m2 && m2.length > 0) return pickPreferredCatalogModel(m2, rowName, org);
    }
  }

  return null;
}

export function getLmarenaCategoryRows(
  category: LeaderboardCategory,
  snapshot: LmarenaSnapshotFile = loadLmarenaSnapshot(),
): LmarenaSnapshotRow[] {
  if (category === 'coding') return snapshot.categories.coding;
  if (category === 'vision') return snapshot.categories.vision;
  if (category === 'reasoning') return snapshot.categories.reasoning;
  return snapshot.categories.overall;
}

export function getLmarenaRatingByModelId(
  models: AIModelInfo[],
  category: LeaderboardCategory = 'overall',
): Map<string, LmarenaSnapshotRow> {
  const snap = loadLmarenaSnapshot();
  const rows = getLmarenaCategoryRows(category, snap);
  const indexes = buildCatalogIndexes(models);
  const map = new Map<string, LmarenaSnapshotRow>();

  for (const r of rows) {
    const matched = matchCatalogModelForLmarenaRow(r.modelName, r.organization, indexes);
    if (!matched) continue;
    const prev = map.get(matched.id);
    if (!prev || r.rating > prev.rating) {
      map.set(matched.id, r);
    }
  }

  return map;
}

export function buildLmarenaLeaderboard(params: {
  category: LeaderboardCategory;
  models: AIModelInfo[];
  sortBy?: LeaderboardSort;
  includeUnrated?: boolean;
}): {
  rankings: LeaderboardEntry[];
  meta: {
    source: string;
    license: string;
    sourceUrl: string;
    publishDate: string;
    fetchedAt: string;
    totalLmarenaModels: number;
    matchedCount: number;
  };
} {
  const { category, models, sortBy = 'elo', includeUnrated = false } = params;
  const snapshot = loadLmarenaSnapshot();
  const rawRows = getLmarenaCategoryRows(category, snapshot);
  const indexes = buildCatalogIndexes(models);

  const matchedCatalogIds = new Set<string>();
  const entries: LeaderboardEntry[] = [];
  let matchedCount = 0;

  for (const row of rawRows) {
    const matched = matchCatalogModelForLmarenaRow(row.modelName, row.organization, indexes);
    if (matched) {
      matchedCount += 1;
      matchedCatalogIds.add(matched.id);
    }

    if (category === 'cost_efficient') {
      if (!matched) continue;
      const avgPrice = (matched.inputPricePerM + matched.outputPricePerM) / 2;
      if (avgPrice > 1.5) continue;
    }

    const versionInfo = extractModelVersionInfo(row.modelName, matched?.id ?? '');
    const provider = matched?.provider ?? (PROVIDER_NORMALIZE[row.organization.toLowerCase()] ?? row.organization);
    const modelId =
      matched?.id ??
      `${provider}/${row.modelName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

    entries.push({
      rank: row.rank,
      modelId: `${modelId}::lmarena::${row.rank}`,
      modelName: row.modelName,
      provider,
      category: matched?.category ?? category,
      elo: Math.round(row.rating),
      votes: row.votes,
      weightedVotes: row.votes,
      confidenceInterval: row.ci,
      wins: 0,
      losses: 0,
      ties: 0,
      winRate: 0,
      benchmarkScore: null,
      externalScore: Math.round(row.rating),
      inputPricePerM: matched?.inputPricePerM ?? 0,
      outputPricePerM: matched?.outputPricePerM ?? 0,
      isRated: true,
      isOfficialLmarena: true,
      officialRank: row.rank,
      versionLabel: versionInfo.versionLabel,
      versionScore: versionInfo.versionScore,
      dateTag: versionInfo.dateTag,
      publishDate: row.publishDate || snapshot.publishDate,
      license: row.license,
      catalogMatched: Boolean(matched),
    });
  }

  // Deduplicate unique key for React rows cleanly while preserving exact matched id when possible
  const seenIds = new Set<string>();
  for (const e of entries) {
    const cleanId = e.modelId.split('::lmarena::')[0];
    if (!seenIds.has(cleanId)) {
      e.modelId = cleanId;
      seenIds.add(cleanId);
    }
  }

  // Sort official LMArena entries
  if (sortBy === 'version') {
    entries.sort((a, b) => {
      const vDiff = (b.versionScore ?? 0) - (a.versionScore ?? 0);
      if (vDiff !== 0) return vDiff;
      const dDiff = (b.dateTag ?? 0) - (a.dateTag ?? 0);
      if (dDiff !== 0) return dDiff;
      if (b.elo !== a.elo) return b.elo - a.elo;
      return (a.officialRank ?? 9999) - (b.officialRank ?? 9999);
    });
  } else {
    entries.sort((a, b) => {
      const rDiff = (a.officialRank ?? 9999) - (b.officialRank ?? 9999);
      if (rDiff !== 0) return rDiff;
      if (b.elo !== a.elo) return b.elo - a.elo;
      return (b.versionScore ?? 0) - (a.versionScore ?? 0);
    });
  }

  // Optionally append remaining unrated catalog models sorted by latest version update
  if (includeUnrated) {
    const unrated: LeaderboardEntry[] = [];
    for (const m of models) {
      if (matchedCatalogIds.has(m.id)) continue;
      if (category === 'cost_efficient' && (m.inputPricePerM + m.outputPricePerM) / 2 > 1.5) continue;
      if (category === 'vision' && m.category !== 'vision' && !m.capabilities.includes('Vision')) continue;
      if (category === 'coding' && m.category !== 'code' && !m.capabilities.includes('Code')) continue;
      if (
        category === 'reasoning' &&
        m.category !== 'reasoning' &&
        m.category !== 'thinking' &&
        !m.capabilities.includes('Reasoning') &&
        !m.capabilities.includes('Thinking')
      ) {
        continue;
      }

      const vInfo = extractModelVersionInfo(m.name, m.id);
      unrated.push({
        rank: 0,
        modelId: m.id,
        modelName: m.name,
        provider: m.provider,
        category: m.category,
        elo: 0,
        votes: 0,
        weightedVotes: 0,
        confidenceInterval: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        winRate: 0,
        benchmarkScore: null,
        externalScore: null,
        inputPricePerM: m.inputPricePerM,
        outputPricePerM: m.outputPricePerM,
        isRated: false,
        isOfficialLmarena: false,
        officialRank: null,
        versionLabel: vInfo.versionLabel,
        versionScore: vInfo.versionScore,
        dateTag: vInfo.dateTag,
        publishDate: snapshot.publishDate,
        catalogMatched: true,
      });
    }

    unrated.sort((a, b) => {
      const vDiff = (b.versionScore ?? 0) - (a.versionScore ?? 0);
      if (vDiff !== 0) return vDiff;
      const dDiff = (b.dateTag ?? 0) - (a.dateTag ?? 0);
      if (dDiff !== 0) return dDiff;
      return a.modelName.localeCompare(b.modelName);
    });

    entries.push(...unrated);
  }

  entries.forEach((entry, idx) => {
    entry.rank = idx + 1;
  });

  return {
    rankings: entries,
    meta: {
      source: snapshot.source,
      license: snapshot.license,
      sourceUrl: snapshot.sourceUrl,
      publishDate: snapshot.publishDate,
      fetchedAt: snapshot.fetchedAt,
      totalLmarenaModels: rawRows.length,
      matchedCount,
    },
  };
}

export function syncLmarenaExternalScoresToDb(models: AIModelInfo[]): number {
  const snapshot = loadLmarenaSnapshot();
  const indexes = buildCatalogIndexes(models);
  const now = new Date().toISOString();

  const categoryPairs: Array<{ cat: LeaderboardCategory; rows: LmarenaSnapshotRow[] }> = [
    { cat: 'overall', rows: snapshot.categories.overall },
    { cat: 'coding', rows: snapshot.categories.coding },
    { cat: 'vision', rows: snapshot.categories.vision },
    { cat: 'reasoning', rows: snapshot.categories.reasoning },
  ];

  let inserted = 0;
  db.exec('BEGIN');
  try {
    db.prepare(`DELETE FROM external_scores WHERE source = 'LMArena'`).run();
    const stmt = db.prepare(
      `INSERT INTO external_scores
        (id, model_id, model_name, provider, source, category, score, elo_equivalent, source_url, tos_verified, updated_at)
       VALUES (?, ?, ?, ?, 'LMArena', ?, ?, ?, ?, 1, ?)`,
    );

    for (const pair of categoryPairs) {
      const seenMatched = new Set<string>();
      for (const row of pair.rows) {
        const matched = matchCatalogModelForLmarenaRow(row.modelName, row.organization, indexes);
        const modelId =
          matched?.id ??
          `${PROVIDER_NORMALIZE[row.organization.toLowerCase()] ?? row.organization}/${row.modelName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
        if (seenMatched.has(modelId)) continue;
        seenMatched.add(modelId);
        stmt.run(
          crypto.randomUUID(),
          modelId,
          row.modelName,
          matched?.provider ?? row.organization,
          pair.cat,
          Math.round(row.rating),
          Math.round(row.rating),
          snapshot.sourceUrl,
          now,
        );
        inserted += 1;
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return inserted;
}

export function seedLmarenaExternalScoresIfNeeded(models: AIModelInfo[]): number {
  const existing = db
    .prepare(`SELECT COUNT(*) as cnt FROM external_scores WHERE source = 'LMArena'`)
    .get() as { cnt: number };
  if (existing.cnt > 0) return existing.cnt;
  return syncLmarenaExternalScoresToDb(models);
}

async function fetchPageWithRetry(url: string, retries = 3): Promise<{
  rows?: Array<{ row: Record<string, unknown> }>;
  num_rows_total?: number;
}> {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(25000) });
      if (res.ok) return (await res.json()) as {
        rows?: Array<{ row: Record<string, unknown> }>;
        num_rows_total?: number;
      };
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
        continue;
      }
      throw new Error(`HTTP ${res.status} fetching LMArena dataset`);
    } catch (err) {
      if (i === retries - 1) throw err;
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
  return {};
}

async function fetchHfCategory(
  config: string,
  category: string,
): Promise<LmarenaSnapshotRow[]> {
  const rows: LmarenaSnapshotRow[] = [];
  let offset = 0;
  const pageSize = 100;

  while (true) {
    const where = encodeURIComponent(`"category"='${category}'`);
    const url = `https://datasets-server.huggingface.co/filter?dataset=lmarena-ai/leaderboard-dataset&config=${config}&split=latest&where=${where}&offset=${offset}&length=${pageSize}`;
    const data = await fetchPageWithRetry(url);
    const pageRows = data.rows ?? [];
    if (pageRows.length === 0) break;

    for (const item of pageRows) {
      const r = item.row;
      const rating = Number(r.rating);
      const lower = Number(r.rating_lower);
      const upper = Number(r.rating_upper);
      rows.push({
        rank: Number(r.rank),
        modelName: String(r.model_name),
        organization: String(r.organization || 'unknown'),
        license: String(r.license || ''),
        rating,
        ratingLower: lower,
        ratingUpper: upper,
        elo: Math.round(rating),
        ci: Math.round((upper - lower) / 2),
        votes: Number(r.vote_count || 0),
        publishDate: String(r.leaderboard_publish_date || '').slice(0, 10),
      });
    }

    offset += pageRows.length;
    if (offset >= Number(data.num_rows_total ?? 0)) break;
  }

  return rows;
}

export async function syncLmarenaFromHuggingFace(models: AIModelInfo[]): Promise<{
  publishDate: string;
  overallCount: number;
  codingCount: number;
  visionCount: number;
  reasoningCount: number;
  dbRowsSaved: number;
}> {
  const overall = await fetchHfCategory('text', 'overall');
  const coding = await fetchHfCategory('text', 'coding');
  const vision = await fetchHfCategory('vision', 'overall');
  const reasoning = await fetchHfCategory('text', 'hard_prompts');
  const webdev = await fetchHfCategory('webdev', 'overall');

  const snapshot: LmarenaSnapshotFile = {
    source: 'lmarena-ai/leaderboard-dataset',
    license: 'CC-BY-4.0',
    sourceUrl: 'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset',
    fetchedAt: new Date().toISOString(),
    publishDate: overall[0]?.publishDate || new Date().toISOString().slice(0, 10),
    categories: { overall, coding, vision, reasoning, webdev },
  };

  fs.mkdirSync(path.dirname(SNAPSHOT_PATH), { recursive: true });
  fs.writeFileSync(SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2));
  clearLmarenaCache();

  const dbRowsSaved = syncLmarenaExternalScoresToDb(models);
  const summary = `LMArena synced (${snapshot.publishDate}): ${overall.length} overall, ${coding.length} coding, ${vision.length} vision, ${reasoning.length} reasoning.`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO notifications (id, type, title, message, is_read, created_at)
     VALUES (?, 'model_update', 'LMArena Elo Updated', ?, 0, ?)`,
  ).run(crypto.randomUUID(), summary, now);

  db.prepare(
    `INSERT INTO catalog_sync_logs
      (id, trigger_type, status, added_count, updated_count, deprecated_count, summary, created_at)
     VALUES (?, 'manual', 'success', 0, ?, 0, ?, ?)`,
  ).run(crypto.randomUUID(), dbRowsSaved, summary, now);

  return {
    publishDate: snapshot.publishDate,
    overallCount: overall.length,
    codingCount: coding.length,
    visionCount: vision.length,
    reasoningCount: reasoning.length,
    dbRowsSaved,
  };
}
