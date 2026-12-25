import type { AIModelInfo, ModelPersonaProfile } from '../../shared/types.ts';
import { anthropicClaudePersona } from './models/anthropicClaude.ts';
import { deepseekPersona } from './models/deepseek.ts';
import { buildCatalogFallbackPersona } from './models/fallback.ts';
import { googleGeminiPersona } from './models/googleGemini.ts';
import { metaLlamaPersona } from './models/metaLlama.ts';
import { mistralPersona } from './models/mistral.ts';
import { openaiGptPersona } from './models/openaiGpt.ts';
import { openaiOSeriesPersona } from './models/openaiOSeries.ts';
import { qwenPersona } from './models/qwen.ts';
import { xaiGrokPersona } from './models/xaiGrok.ts';
import type { PersonaRule } from './types.ts';

const BUILT_IN_RULES: PersonaRule[] = [
  anthropicClaudePersona,
  openaiOSeriesPersona,
  openaiGptPersona,
  googleGeminiPersona,
  deepseekPersona,
  xaiGrokPersona,
  mistralPersona,
  metaLlamaPersona,
  qwenPersona,
];

const dynamicRules: PersonaRule[] = [];

export function registerPersonaRule(rule: PersonaRule): void {
  dynamicRules.unshift(rule);
}

export function clearDynamicPersonaRules(): void {
  dynamicRules.length = 0;
}

export function getRegisteredPersonaFiles(): string[] {
  return [...dynamicRules, ...BUILT_IN_RULES]
    .map((r) => r.profile.sourceFile)
    .filter((f): f is string => Boolean(f));
}

export function resolveModelPersona(model: AIModelInfo): ModelPersonaProfile {
  const provider = model.provider.toLowerCase();
  const id = model.id.toLowerCase();
  const name = model.name.toLowerCase();

  for (const rule of [...dynamicRules, ...BUILT_IN_RULES]) {
    if (rule.match(provider, id, name)) {
      return {
        ...rule.profile,
        id: `${rule.profile.id}:${model.id}`,
        label: `${model.name} — ${rule.profile.label}`,
      };
    }
  }

  return buildCatalogFallbackPersona(model);
}
