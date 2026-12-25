import test from 'node:test';
import assert from 'node:assert/strict';
import { findModelById } from '../shared/modelsCatalog.ts';
import {
  buildModelSystemInstruction,
  resolveEffectiveResponseMode,
} from './responseStyle.ts';

test('buildModelSystemInstruction reflects model identity, markdown style, and no internal workspace preamble', () => {
  const model = findModelById('google/gemini-3-flash-preview');
  const prompt = buildModelSystemInstruction({
    model,
    responseMode: 'Fast',
  });

  assert.match(prompt, /You are Gemini 3 Flash Preview/);
  assert.match(prompt, /developed by google/i);
  assert.match(prompt, /exact language of the user prompt/i);
  assert.match(prompt, /Markdown tables/i);
  assert.match(prompt, /FAST MODE/);
  assert.doesNotMatch(prompt, /operating in the AI Chat Hub workspace/i);
});

test('buildModelSystemInstruction adapts depth for Thinking, Reasoning, and Code Mode', () => {
  const model = findModelById('anthropic/claude-opus-4.7');
  const thinking = buildModelSystemInstruction({
    model,
    responseMode: 'Thinking',
    systemPrompt: 'Custom user instruction',
  });
  assert.match(thinking, /Custom user instruction/);
  assert.match(thinking, /THINKING MODE/);
  assert.match(thinking, /<thinking>/);

  const reasoning = buildModelSystemInstruction({
    model,
    responseMode: 'Reasoning',
    codeMode: true,
  });
  assert.match(reasoning, /REASONING MODE/);
  assert.match(reasoning, /CODE MODE ACTIVE/);
});

test('resolveEffectiveResponseMode honors explicit variant suffixes and otherwise uses settings default', () => {
  assert.equal(
    resolveEffectiveResponseMode(findModelById('openai/o4-mini-high:nitro'), 'Reasoning'),
    'Fast',
  );
  assert.equal(
    resolveEffectiveResponseMode(findModelById('openai/o4-mini-high:thinking'), 'Fast'),
    'Thinking',
  );
  assert.equal(
    resolveEffectiveResponseMode(findModelById('openai/o4-mini-high:reasoning'), 'Fast'),
    'Reasoning',
  );
  assert.equal(
    resolveEffectiveResponseMode(findModelById('google/gemini-3-flash-preview'), 'Fast'),
    'Fast',
  );
  assert.equal(
    resolveEffectiveResponseMode(findModelById('google/gemini-3-flash-preview'), 'Thinking'),
    'Thinking',
  );
});
