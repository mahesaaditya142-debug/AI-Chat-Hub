import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_COMPARE_SECONDARY_ID,
  DEFAULT_MODEL_ID,
  MODELS_CATALOG,
  filterModels,
  findModelById,
  formatPricePerM,
  getCatalogStats,
  pickBattlePair,
} from './modelsCatalog.ts';

test('catalog stats match live reference website totals (2873 models, 2859 active, 160 providers)', () => {
  const stats = getCatalogStats(MODELS_CATALOG);
  assert.equal(stats.totalModels, 2873);
  assert.equal(stats.activeModels, 2859);
  assert.equal(stats.providerCount, 160);
});

test('catalog has unique ids and preserves live reference ordering, new versions, and updated specs', () => {
  const uniqueIds = new Set(MODELS_CATALOG.map((m) => m.id));
  assert.equal(uniqueIds.size, 2873);

  assert.equal(MODELS_CATALOG[0].id, 'tencent/hy4.1-flash');
  assert.equal(MODELS_CATALOG[0].name, 'Hy4.1 flash');
  assert.equal(MODELS_CATALOG[1].id, 'openai/gpt-6.2-cyber');
  assert.equal(MODELS_CATALOG[1].name, 'GPT-6.2 Cyber');
  assert.equal(MODELS_CATALOG[2].id, 'anthropic/claude-opus-5.6');
  assert.equal(MODELS_CATALOG[2].name, 'Claude Opus 5.6');
  assert.equal(MODELS_CATALOG[3].id, 'anthropic/claude-opus-5.6:batch');
  assert.equal(MODELS_CATALOG[4].id, 'anthropic/claude-sonnet-5.6');
  assert.equal(MODELS_CATALOG[5].id, 'anthropic/claude-sonnet-5.6:batch');
  assert.equal(MODELS_CATALOG[6].id, 'subquadratic/subq-savant-1.5');
  assert.equal(MODELS_CATALOG[7].id, 'prime-intellect/intellect-4');
  assert.equal(MODELS_CATALOG[7].name, 'INTELLECT-4');
  assert.equal(findModelById('scaledown/toolcall-fast').name, 'Toolcall Fast');
  assert.equal(findModelById('scaledown/toolcall-fast:nitro').name, 'Toolcall Fast (Fast)');
  assert.equal(findModelById('tencent/hy4.1-flash:thinking').name, 'Hy4.1 flash (Thinking)');
  assert.equal(findModelById('google/gemini-nano-banana-3:batch').name, 'Nano Banana 3 (batch)');
  assert.equal(findModelById('particle-ai/particle-1:free').name, 'Particle-1 (free)');
  assert.equal(findModelById('google/gemini-helium').name, 'Gemini Helium');
  assert.equal(findModelById('nex-agi/nex-ic').name, 'Nex-IC');

  assert.equal(findModelById(DEFAULT_MODEL_ID).name, 'Gemini 3 Flash Preview');
  assert.equal(findModelById(DEFAULT_COMPARE_SECONDARY_ID).name, 'GPT-4o');
  assert.equal(findModelById('anthropic/claude-opus-4.7').name, 'Claude Opus 4.7');
  assert.equal(findModelById('anthropic/claude-mythos-preview').name, 'Claude Mythos Preview');
  assert.equal(findModelById('google/gemini-3.1-pro-preview').name, 'Gemini 3.1 Pro Preview');
  assert.equal(findModelById('openai/o4-mini-high:thinking').name, 'o4 Mini High (Thinking)');

  const dsFlash = findModelById('deepseek/deepseek-v4.1-flash-1214');
  assert.equal(dsFlash.name, 'DeepSeek V4.1 Flash 1214');
  assert.equal(dsFlash.maxOutputTokens, 262144);
  assert.equal(formatPricePerM(dsFlash.outputPricePerM), '$0.21/M');

  const gpt56Sol = findModelById('openai/gpt-5.6-sol');
  assert.equal(formatPricePerM(gpt56Sol.inputPricePerM), '$5.50/M');
  assert.equal(formatPricePerM(gpt56Sol.outputPricePerM), '$33.00/M');

  const museEmber = findModelById('meta/muse-ember');
  assert.equal(museEmber.maxOutputTokens, 524288);

  const juice = findModelById('juice/juice-1');
  assert.equal(formatPricePerM(juice.inputPricePerM), '$4.00/M');
  assert.equal(formatPricePerM(juice.outputPricePerM), '$22.00/M');

  const qwen4 = findModelById('qwen/qwen4-35b-a3b');
  assert.equal(formatPricePerM(qwen4.inputPricePerM), '$0.02/M');
  assert.equal(formatPricePerM(qwen4.outputPricePerM), '$0.15/M');

  assert.equal(
    MODELS_CATALOG.some((m) => m.id === 'thinkingmachines/inkling-small'),
    false,
  );
  assert.equal(
    MODELS_CATALOG.some((m) => m.id === '~google/gemini-hydrogen-latest'),
    false,
  );
  assert.equal(findModelById('openai/gpt-1').status, 'Inactive');
});

test('filterModels narrows by query, provider, capability, and response mode', () => {
  const claudeThinking = filterModels(MODELS_CATALOG, {
    query: 'claude',
    provider: 'anthropic',
    capability: 'Thinking',
    mode: 'Thinking',
    status: 'Active',
  });
  assert.ok(claudeThinking.length >= 1);
  for (const model of claudeThinking) {
    assert.equal(model.provider, 'anthropic');
    assert.equal(model.responseMode, 'Thinking');
    assert.ok(model.capabilities.includes('Thinking'));
    assert.equal(model.status, 'Active');
  }
});

test('findModelById falls back safely to default model', () => {
  const fallback = findModelById('nonexistent/model');
  assert.equal(fallback.id, DEFAULT_MODEL_ID);
});

test('pickBattlePair selects two distinct active models', () => {
  const [a, b] = pickBattlePair();
  assert.notEqual(a.id, b.id);
  assert.equal(a.status, 'Active');
  assert.equal(b.status, 'Active');
});

test('formatPricePerM renders fixed 2-decimal pricing', () => {
  assert.equal(formatPricePerM(0.15), '$0.15/M');
  assert.equal(formatPricePerM(3), '$3.00/M');
});
