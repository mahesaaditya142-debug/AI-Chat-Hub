import assert from 'node:assert/strict';
import test from 'node:test';
import { MODELS_CATALOG } from '../shared/modelsCatalog.ts';
import {
  buildLmarenaLeaderboard,
  extractModelVersionInfo,
  loadLmarenaSnapshot,
} from './lmarena.ts';

test('loadLmarenaSnapshot returns official lmarena-ai/leaderboard-dataset entries', () => {
  const snap = loadLmarenaSnapshot();
  assert.equal(snap.source, 'lmarena-ai/leaderboard-dataset');
  assert.equal(snap.license, 'CC-BY-4.0');
  assert.ok(snap.categories.overall.length >= 400);
  assert.ok(snap.categories.coding.length >= 400);
  assert.ok(snap.categories.vision.length >= 150);
  assert.ok(snap.categories.reasoning.length >= 400);
  assert.ok(snap.categories.overall[0].elo > 1400);
});

test('extractModelVersionInfo extracts clean versions and date tags for version sorting', () => {
  const gpt63 = extractModelVersionInfo('GPT-6.3 Astra (Max)', 'openai/gpt-6.3-astra');
  assert.equal(gpt63.versionLabel, 'v6.3');
  assert.equal(gpt63.versionScore, 6.3);

  const fable52 = extractModelVersionInfo('Claude Fable 5.2 (Max)', 'anthropic/claude-fable-5.2');
  assert.equal(fable52.versionLabel, 'v5.2');
  assert.ok(gpt63.versionScore > fable52.versionScore);

  const gemini4 = extractModelVersionInfo('Gemini 4 Carbon (High)', 'google/gemini-4-carbon');
  assert.equal(gemini4.versionLabel, 'v4');
  assert.equal(gemini4.versionScore, 4);

  const deepseek = extractModelVersionInfo('DeepSeek V4.1 Flash 1214', 'deepseek/deepseek-v4.1-flash-1214');
  assert.equal(deepseek.versionLabel, 'v4.1');
  assert.equal(deepseek.dateTag, 20261214);

  assert.equal(extractModelVersionInfo('MiniMax-M2.7').versionLabel, 'v2.7');
  assert.equal(extractModelVersionInfo('Kimi K2.6').versionLabel, 'v2.6');
  assert.equal(extractModelVersionInfo('Qwen3.8-Max').versionLabel, 'v3.8');
});

test('buildLmarenaLeaderboard returns exact official LMArena ordering and version sorting', () => {
  const byElo = buildLmarenaLeaderboard({
    category: 'overall',
    models: MODELS_CATALOG,
    sortBy: 'elo',
    includeUnrated: false,
  });

  assert.ok(byElo.rankings.length >= 400);
  assert.equal(byElo.rankings[0].isOfficialLmarena, true);
  assert.equal(byElo.rankings[0].elo, 1547);
  assert.equal(byElo.rankings[0].modelName, 'GPT-6.3 Astra (Max)');
  assert.ok(byElo.rankings[0].elo >= byElo.rankings[1].elo);

  const byVersion = buildLmarenaLeaderboard({
    category: 'overall',
    models: MODELS_CATALOG,
    sortBy: 'version',
    includeUnrated: false,
  });

  assert.ok(
    (byVersion.rankings[0].versionScore ?? 0) >= (byVersion.rankings[1].versionScore ?? 0),
  );
  assert.ok(
    (byVersion.rankings[1].versionScore ?? 0) >= (byVersion.rankings[5].versionScore ?? 0),
  );
});

test('buildLmarenaLeaderboard appends unrated catalog models when includeUnrated is true', () => {
  const full = buildLmarenaLeaderboard({
    category: 'overall',
    models: MODELS_CATALOG,
    sortBy: 'elo',
    includeUnrated: true,
  });

  assert.ok(full.rankings.length >= MODELS_CATALOG.length);
  const unratedRows = full.rankings.filter((r) => r.isRated === false);
  assert.ok(unratedRows.length > 0);
  assert.equal(unratedRows[0].elo, 0);
});
