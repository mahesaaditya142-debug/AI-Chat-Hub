import test from 'node:test';
import assert from 'node:assert/strict';
import { MODELS_CATALOG } from '../shared/modelsCatalog.ts';
import {
  ELO_K,
  INITIAL_ELO,
  calculateBradleyTerryRatings,
  calculateEloLeaderboard,
  computeConfidenceInterval,
  expectedScore,
  updateElo,
  winnerToOutcome,
} from './elo.ts';

test('expectedScore, updateElo (K=32, base 1000), and winnerToOutcome follow exact spec', () => {
  assert.equal(INITIAL_ELO, 1000.0);
  assert.equal(ELO_K, 32);
  assert.equal(expectedScore(1000, 1000), 0.5);
  const [newRa, newRb] = updateElo(1000, 1000, 1.0);
  assert.equal(newRa, 1016);
  assert.equal(newRb, 984);

  assert.equal(winnerToOutcome('a'), 1.0);
  assert.equal(winnerToOutcome('A'), 1.0);
  assert.equal(winnerToOutcome('b'), 0.0);
  assert.equal(winnerToOutcome('tie'), 0.5);
  assert.equal(winnerToOutcome('both_bad'), null);
});

test('calculateEloLeaderboard includes all catalog models at base 1000 and ignores both_bad', () => {
  const rows = calculateEloLeaderboard({
    models: MODELS_CATALOG,
    category: 'overall',
    votes: [
      {
        modelAId: 'google/gemini-3-flash-preview',
        modelBId: 'openai/gpt-4o',
        winner: 'A',
        weight: 1.0,
      },
      {
        modelAId: 'google/gemini-3-flash-preview',
        modelBId: 'openai/gpt-4o',
        winner: 'both_bad',
        weight: 1.0,
      },
      {
        modelAId: 'google/gemini-3-flash-preview',
        modelBId: 'openai/gpt-4o',
        winner: 'A',
        weight: 1.0,
      },
    ],
  });

  assert.equal(rows.length, MODELS_CATALOG.length);
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[0].modelId, 'google/gemini-3-flash-preview');
  assert.equal(rows[0].votes, 2);
  assert.ok(rows[0].elo > INITIAL_ELO);
  const loser = rows.find((r) => r.modelId === 'openai/gpt-4o');
  assert.ok(loser && loser.elo < INITIAL_ELO && loser.votes === 2);
  assert.ok(rows[0].confidenceInterval < computeConfidenceInterval(0));
});

test('weighted votes move Elo less for low-weight guest votes than established accounts', () => {
  const highWeight = calculateEloLeaderboard({
    models: MODELS_CATALOG,
    category: 'overall',
    votes: [
      {
        modelAId: 'google/gemini-3-flash-preview',
        modelBId: 'openai/gpt-4o',
        winner: 'A',
        weight: 1.0,
      },
    ],
  });
  const lowWeight = calculateEloLeaderboard({
    models: MODELS_CATALOG,
    category: 'overall',
    votes: [
      {
        modelAId: 'google/gemini-3-flash-preview',
        modelBId: 'openai/gpt-4o',
        winner: 'A',
        weight: 0.35,
      },
    ],
  });
  assert.ok(highWeight[0].elo > lowWeight[0].elo);
});

test('calculateBradleyTerryRatings is order-independent and centers around 1000', () => {
  const v1 = [
    { modelAId: 'm1', modelBId: 'm2', outcome: 1.0, weight: 1.0 },
    { modelAId: 'm2', modelBId: 'm3', outcome: 1.0, weight: 1.0 },
    { modelAId: 'm1', modelBId: 'm3', outcome: 1.0, weight: 1.0 },
  ];
  const v2 = [...v1].reverse();
  const r1 = calculateBradleyTerryRatings(v1);
  const r2 = calculateBradleyTerryRatings(v2);

  assert.ok(Math.abs((r1.get('m1') ?? 0) - (r2.get('m1') ?? 0)) < 1e-6);
  assert.ok((r1.get('m1') ?? 0) > (r1.get('m2') ?? 0));
  assert.ok((r1.get('m2') ?? 0) > (r1.get('m3') ?? 0));
  const avg = ((r1.get('m1') ?? 0) + (r1.get('m2') ?? 0) + (r1.get('m3') ?? 0)) / 3;
  assert.ok(Math.abs(avg - INITIAL_ELO) < 1e-4);
});

test('calculateEloLeaderboard filters cost_efficient and includes benchmark scores', () => {
  const rows = calculateEloLeaderboard({
    models: MODELS_CATALOG,
    category: 'cost_efficient',
    votes: [],
    benchmarkScores: {
      'mistralai/mistral-5-nano': 85,
      'openai/gpt-6.3-astra': 95,
    },
  });
  assert.ok(rows.some((r) => r.modelId === 'mistralai/mistral-5-nano'));
  assert.ok(!rows.some((r) => r.modelId === 'openai/gpt-6.3-astra'));
});
