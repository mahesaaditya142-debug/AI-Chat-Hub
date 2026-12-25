import type {
  AIModelInfo,
  LeaderboardCategory,
  LeaderboardEntry,
} from '../shared/types.ts';

export interface RawVoteRecord {
  modelAId: string;
  modelBId: string;
  winner: 'A' | 'B' | 'tie' | 'both_bad' | 'a' | 'b';
  weight?: number;
  category?: string;
}

export interface BenchmarkLookup {
  [modelId: string]: number;
}

export interface ExternalScoreLookup {
  [modelId: string]: number;
}

export type ScoringMethod = 'elo' | 'bradley_terry';

export const INITIAL_ELO = 1000.0;
export const ELO_K = 32;

export function expectedScore(ra: number, rb: number): number {
  return 1 / (1 + Math.pow(10, (rb - ra) / 400));
}

export function updateElo(
  ra: number,
  rb: number,
  outcome: number,
  weight = 1.0,
): [number, number] {
  const safeWeight = Number.isFinite(weight) && weight > 0 ? Math.min(1, weight) : 1.0;
  const k = ELO_K * safeWeight;
  const ea = expectedScore(ra, rb);
  const eb = 1 - ea;
  const newRa = ra + k * (outcome - ea);
  const newRb = rb + k * ((1 - outcome) - eb);
  return [newRa, newRb];
}

export function winnerToOutcome(winner: string): number | null {
  const key = winner.toLowerCase();
  if (key === 'a') return 1.0;
  if (key === 'b') return 0.0;
  if (key === 'tie') return 0.5;
  // "both_bad" is intentionally excluded from Elo / Bradley-Terry updates
  return null;
}

export function matchesLeaderboardCategory(
  model: AIModelInfo,
  category: LeaderboardCategory,
): boolean {
  if (category === 'overall') return true;
  if (category === 'coding') {
    return (
      model.category === 'code' ||
      model.capabilities.includes('Code') ||
      /\b(code|coder|codex|codestral|devstral|sonnet|opus|gpt-4o|gpt-5|deepseek)\b/i.test(
        `${model.id} ${model.name}`,
      )
    );
  }
  if (category === 'vision') {
    return model.category === 'vision' || model.capabilities.includes('Vision');
  }
  if (category === 'reasoning') {
    return (
      model.category === 'reasoning' ||
      model.category === 'thinking' ||
      model.capabilities.includes('Reasoning') ||
      model.capabilities.includes('Thinking')
    );
  }
  if (category === 'cost_efficient') {
    const avgCost = (model.inputPricePerM + model.outputPricePerM) / 2;
    return avgCost <= 1.5;
  }
  return true;
}

export function computeConfidenceInterval(weightedVotes: number): number {
  const safeVotes = Math.max(0, weightedVotes);
  if (safeVotes <= 0) return 140;
  // Standard 95% Elo uncertainty estimate that strictly narrows with more weighted matches
  const ci = 1.96 * (70 / Math.sqrt(safeVotes + 1));
  return Math.round(Math.max(8, Math.min(139, ci)));
}

/**
 * Order-independent Bradley-Terry batch rating estimation via iterative MM updates,
 * scaled to the Elo scale centered around INITIAL_ELO (1000.0).
 */
export function calculateBradleyTerryRatings(
  votes: Array<{ modelAId: string; modelBId: string; outcome: number; weight: number }>,
  iterations = 40,
): Map<string, number> {
  const ids = new Set<string>();
  const wins = new Map<string, number>();
  const pairTotals = new Map<string, Map<string, number>>();

  const addPair = (a: string, b: string, w: number) => {
    let row = pairTotals.get(a);
    if (!row) {
      row = new Map<string, number>();
      pairTotals.set(a, row);
    }
    row.set(b, (row.get(b) ?? 0) + w);
  };

  for (const v of votes) {
    if (v.modelAId === v.modelBId) continue;
    ids.add(v.modelAId);
    ids.add(v.modelBId);
    const w = Math.max(0.05, Math.min(1, v.weight));
    wins.set(v.modelAId, (wins.get(v.modelAId) ?? 0) + w * v.outcome);
    wins.set(v.modelBId, (wins.get(v.modelBId) ?? 0) + w * (1 - v.outcome));
    addPair(v.modelAId, v.modelBId, w);
    addPair(v.modelBId, v.modelAId, w);
  }

  const allIds = Array.from(ids);
  const ratings = new Map<string, number>();
  if (allIds.length === 0) return ratings;

  const strength = new Map<string, number>();
  for (const id of allIds) strength.set(id, 1.0);

  // Small prior (0.5 virtual win/loss vs average) prevents divergence for undefeated models
  const priorStrength = 0.5;

  for (let iter = 0; iter < iterations; iter++) {
    const nextStrength = new Map<string, number>();
    let logSum = 0;

    for (const i of allIds) {
      const wi = (wins.get(i) ?? 0) + priorStrength;
      const pi = strength.get(i) ?? 1.0;
      let denom = priorStrength * 2 / (pi + 1.0);
      const opponents = pairTotals.get(i);
      if (opponents) {
        for (const [j, nij] of opponents.entries()) {
          const pj = strength.get(j) ?? 1.0;
          denom += nij / (pi + pj);
        }
      }
      const updated = Math.max(1e-6, wi / Math.max(1e-6, denom));
      nextStrength.set(i, updated);
      logSum += Math.log(updated);
    }

    // Re-center geometric mean to 1.0 so average Elo stays anchored at 1000
    const geoMean = Math.exp(logSum / allIds.length);
    for (const id of allIds) {
      strength.set(id, (nextStrength.get(id) ?? 1.0) / geoMean);
    }
  }

  const scale = 400 / Math.LN10;
  for (const id of allIds) {
    const p = strength.get(id) ?? 1.0;
    ratings.set(id, INITIAL_ELO + scale * Math.log(p));
  }

  return ratings;
}

export function calculateEloLeaderboard(params: {
  votes: RawVoteRecord[];
  models: AIModelInfo[];
  category: LeaderboardCategory;
  benchmarkScores?: BenchmarkLookup;
  externalScores?: ExternalScoreLookup;
  includeUnvoted?: boolean;
  method?: ScoringMethod;
}): LeaderboardEntry[] {
  const {
    votes,
    models,
    category,
    benchmarkScores = {},
    externalScores = {},
    includeUnvoted = true,
    method = 'elo',
  } = params;

  const modelMap = new Map<string, AIModelInfo>();
  for (const m of models) {
    modelMap.set(m.id, m);
  }

  interface State {
    elo: number;
    votes: number;
    weightedVotes: number;
    wins: number;
    losses: number;
    ties: number;
  }

  const states = new Map<string, State>();

  const ensure = (id: string): State => {
    let s = states.get(id);
    if (!s) {
      s = { elo: INITIAL_ELO, votes: 0, weightedVotes: 0, wins: 0, losses: 0, ties: 0 };
      states.set(id, s);
    }
    return s;
  };

  const validBtVotes: Array<{
    modelAId: string;
    modelBId: string;
    outcome: number;
    weight: number;
  }> = [];

  for (const v of votes) {
    const modelA = modelMap.get(v.modelAId);
    const modelB = modelMap.get(v.modelBId);
    if (!modelA || !modelB) continue;

    if (
      category !== 'overall' &&
      v.category !== category &&
      (!matchesLeaderboardCategory(modelA, category) ||
        !matchesLeaderboardCategory(modelB, category))
    ) {
      continue;
    }

    const outcome = winnerToOutcome(v.winner);
    if (outcome === null) {
      // "both_bad" does not affect Elo rating
      continue;
    }

    const weight = Number.isFinite(v.weight) && (v.weight ?? 0) > 0 ? Number(v.weight) : 1.0;
    const stateA = ensure(modelA.id);
    const stateB = ensure(modelB.id);

    if (outcome === 1.0) {
      stateA.wins += 1;
      stateB.losses += 1;
    } else if (outcome === 0.0) {
      stateB.wins += 1;
      stateA.losses += 1;
    } else {
      stateA.ties += 1;
      stateB.ties += 1;
    }

    const [newRa, newRb] = updateElo(stateA.elo, stateB.elo, outcome, weight);
    stateA.elo = newRa;
    stateB.elo = newRb;
    stateA.votes += 1;
    stateB.votes += 1;
    stateA.weightedVotes += weight;
    stateB.weightedVotes += weight;

    validBtVotes.push({ modelAId: modelA.id, modelBId: modelB.id, outcome, weight });
  }

  if (method === 'bradley_terry' && validBtVotes.length > 0) {
    const btRatings = calculateBradleyTerryRatings(validBtVotes);
    for (const [id, rating] of btRatings.entries()) {
      const st = states.get(id);
      if (st) st.elo = rating;
    }
  }

  // Also include models that have internal benchmark scores or external reference scores
  for (const id of Object.keys(benchmarkScores)) {
    const m = modelMap.get(id);
    if (m && matchesLeaderboardCategory(m, category)) {
      ensure(id);
    }
  }
  for (const id of Object.keys(externalScores)) {
    const m = modelMap.get(id);
    if (m && matchesLeaderboardCategory(m, category)) {
      ensure(id);
    }
  }

  // Include every model from the catalog matching the category (default baseline Elo 1000.0)
  if (includeUnvoted) {
    for (const m of models) {
      if (matchesLeaderboardCategory(m, category)) {
        ensure(m.id);
      }
    }
  }

  const rows: LeaderboardEntry[] = [];
  for (const [modelId, st] of states.entries()) {
    const model = modelMap.get(modelId);
    if (!model) continue;
    if (category !== 'overall' && !matchesLeaderboardCategory(model, category)) {
      continue;
    }

    const totalDecided = st.wins + st.losses + st.ties;
    const winRate =
      totalDecided > 0
        ? Math.round(((st.wins + st.ties * 0.5) / totalDecided) * 100)
        : 0;

    const bench = benchmarkScores[modelId] ?? null;
    const ext = externalScores[modelId] ?? null;
    let displayElo = st.elo;
    if (st.votes === 0 && ext !== null) {
      displayElo = ext;
    } else if (st.votes === 0 && bench !== null) {
      displayElo = INITIAL_ELO + bench * 4;
    }

    rows.push({
      rank: 0,
      modelId: model.id,
      modelName: model.name,
      provider: model.provider,
      category: model.category,
      elo: Math.round(displayElo),
      votes: st.votes,
      weightedVotes: Math.round(st.weightedVotes * 100) / 100,
      confidenceInterval: computeConfidenceInterval(st.weightedVotes),
      wins: st.wins,
      losses: st.losses,
      ties: st.ties,
      winRate,
      benchmarkScore: bench,
      externalScore: ext,
      inputPricePerM: model.inputPricePerM,
      outputPricePerM: model.outputPricePerM,
    });
  }

  rows.sort((a, b) => {
    if (b.elo !== a.elo) return b.elo - a.elo;
    if (b.votes !== a.votes) return b.votes - a.votes;
    return a.modelName.localeCompare(b.modelName);
  });

  rows.forEach((row, idx) => {
    row.rank = idx + 1;
  });

  return rows;
}
