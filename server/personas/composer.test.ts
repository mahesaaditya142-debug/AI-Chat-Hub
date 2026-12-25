import test from 'node:test';
import assert from 'node:assert/strict';
import { findModelById } from '../../shared/modelsCatalog.ts';
import {
  composePersonaSystemPrompt,
  extractVisibleThinking,
} from './composer.ts';
import { postProcessModelResponse } from './postProcessor.ts';
import {
  clearDynamicPersonaRules,
  getRegisteredPersonaFiles,
  registerPersonaRule,
  resolveModelPersona,
} from './registry.ts';

test('resolveModelPersona maps each major provider family to its dedicated persona file', () => {
  const claude = resolveModelPersona(findModelById('anthropic/claude-opus-5.6'));
  const oSeries = resolveModelPersona(findModelById('openai/o4-mini-high:thinking'));
  const gpt = resolveModelPersona(findModelById('openai/gpt-6.2-cyber'));
  const grok = resolveModelPersona(findModelById('x-ai/grok-4.7'));
  const gemini = resolveModelPersona(findModelById('google/gemini-helium'));
  const deepseek = resolveModelPersona(findModelById('deepseek/deepseek-v4.1-flash-1214'));
  const mistral = resolveModelPersona(findModelById('mistralai/mistral-5-flash'));
  const llama = resolveModelPersona(findModelById('meta/muse-glimmer-1.5'));
  const qwen = resolveModelPersona(findModelById('qwen/qwen4-35b-a3b'));
  const fallback = resolveModelPersona(findModelById('subquadratic/subq-savant-1.5'));

  assert.equal(claude.sourceFile, 'server/personas/models/anthropicClaude.ts');
  assert.equal(oSeries.sourceFile, 'server/personas/models/openaiOSeries.ts');
  assert.equal(gpt.sourceFile, 'server/personas/models/openaiGpt.ts');
  assert.equal(grok.sourceFile, 'server/personas/models/xaiGrok.ts');
  assert.equal(gemini.sourceFile, 'server/personas/models/googleGemini.ts');
  assert.equal(deepseek.sourceFile, 'server/personas/models/deepseek.ts');
  assert.equal(mistral.sourceFile, 'server/personas/models/mistral.ts');
  assert.equal(llama.sourceFile, 'server/personas/models/metaLlama.ts');
  assert.equal(qwen.sourceFile, 'server/personas/models/qwen.ts');
  assert.equal(fallback.sourceFile, 'server/personas/models/fallback.ts');
  assert.ok(getRegisteredPersonaFiles().length >= 9);
});

test('dynamic persona registration allows adding new model personas without editing core logic', () => {
  try {
    registerPersonaRule({
      match: (provider) => provider.includes('subquadratic'),
      profile: {
        id: 'subq-custom',
        label: 'SubQ Custom',
        sourceFile: 'server/personas/models/subquadratic.ts',
        corePersonality: 'Long-context specialist.',
        valueAlignment: 'Clarity and accuracy.',
        writingStyleAndTone: 'Crisp.',
        emojiPolicy: 'None.',
        markdownFormatting: 'Tables and bullets.',
        reasoningSignature: 'Trace dependencies across long contexts.',
        safetyAndRefusal: 'Brief neutral refusal.',
        humorStyle: 'None.',
        verbosityLevel: 'low',
        typicalResponseStructure: 'Answer -> Evidence.',
        fewShotExample: 'User: Ping\nAssistant: Pong.',
      },
    });
    const resolved = resolveModelPersona(findModelById('subquadratic/subq-savant-1.5'));
    assert.match(resolved.label, /SubQ Custom/);
  } finally {
    clearDynamicPersonaRules();
  }
});

test('composePersonaSystemPrompt combines base persona, mode modifier, multimodal rules, and mode-specific few-shot', () => {
  const model = findModelById('anthropic/claude-opus-5.6');
  const thinking = composePersonaSystemPrompt({
    model,
    responseMode: 'Thinking',
  });
  const reasoning = composePersonaSystemPrompt({
    model,
    responseMode: 'Reasoning',
  });
  const fast = composePersonaSystemPrompt({
    model,
    responseMode: 'Fast',
  });

  assert.match(thinking, /<thinking>\.\.\.<\/thinking>/);
  assert.match(thinking, /Style Anchor \(Thinking few-shot\)/);
  assert.match(thinking, /Image, Vision, Audio, Video, or Search/);
  assert.match(reasoning, /Non-Verbose/);
  assert.match(reasoning, /do NOT emit <thinking> tags/i);
  assert.match(reasoning, /Style Anchor \(Reasoning few-shot\)/);
  assert.match(fast, /FAST MODE/);
  assert.match(fast, /Lead immediately with the answer/);
  assert.match(fast, /Style Anchor \(Fast few-shot\)/);
});

test('extractVisibleThinking cleanly splits CoT reasoning from final answer', () => {
  const parsed = extractVisibleThinking(
    '<thinking>\nStep 1: check constraints\nStep 2: compare options\n</thinking>\n\n**Final Answer:** Use PostgreSQL.',
  );
  assert.equal(parsed.thinkingSummary, 'Step 1: check constraints\nStep 2: compare options');
  assert.equal(parsed.answerText, '**Final Answer:** Use PostgreSQL.');
});

test('postProcessModelResponse strips filler, converts raw math commands, and preserves code blocks', () => {
  const cleaned = postProcessModelResponse(
    'Pertanyaan yang bagus! Berikut penjelasannya:\n\n\nHasil: 17 \\times 23 = 391 dan a \\leq b.\n\n```ts\nconst formula = "17 \\\\times 23";\n```',
    { responseMode: 'Fast', userPrompt: 'Berapa 17 * 23?' },
  );
  assert.ok(!/^Pertanyaan yang bagus/i.test(cleaned));
  assert.match(cleaned, /17 × 23 = 391/);
  assert.match(cleaned, /a ≤ b/);
  assert.match(cleaned, /const formula = "17 \\\\times 23";/);
});
