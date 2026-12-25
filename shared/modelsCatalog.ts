import {
  REFERENCE_MODELS,
  type RawReferenceModel,
} from './referenceModelsData.ts';
import type {
  AIModelInfo,
  GeminiRuntimeModel,
  ModelCapability,
  ResponseMode,
} from './types.ts';

function deriveCapabilities(
  raw: Pick<
    RawReferenceModel,
    'supportsVision' | 'supportsThinking' | 'supportsReasoning' | 'category' | 'name' | 'id'
  >,
): ModelCapability[] {
  const caps: ModelCapability[] = [];
  if (raw.supportsVision) caps.push('Vision');
  if (raw.supportsThinking) caps.push('Thinking');
  if (raw.supportsReasoning) caps.push('Reasoning');
  if (
    raw.category === 'audio' ||
    /\b(audio|whisper|tts|speech|voice|sonic|lyria)\b/i.test(`${raw.name} ${raw.id}`)
  ) {
    caps.push('Audio');
  }
  if (
    raw.category === 'code' ||
    /\b(code|coder|codex|codestral|devstral|starcoder|sweep)\b/i.test(
      `${raw.name} ${raw.id}`,
    )
  ) {
    caps.push('Code');
  }
  return caps;
}

function inferResponseMode(raw: RawReferenceModel): ResponseMode {
  if (raw.category === 'thinking' || raw.id.endsWith(':thinking')) return 'Thinking';
  if (raw.category === 'reasoning' || raw.id.endsWith(':reasoning')) return 'Reasoning';
  if (raw.category === 'fast' || raw.id.endsWith(':nitro')) return 'Fast';
  if (raw.supportsThinking) return 'Thinking';
  if (raw.supportsReasoning) return 'Reasoning';
  return 'Fast';
}

function inferRuntimeModel(
  raw: RawReferenceModel,
  responseMode: ResponseMode,
): GeminiRuntimeModel {
  if (responseMode === 'Fast') {
    return 'gemini-3.5-flash-lite';
  }
  if (
    /\b(lite|mini|nano|haiku|small|flash|micro|7b|8b|3b|2b|1b)\b/i.test(
      `${raw.id} ${raw.name}`,
    )
  ) {
    return 'gemini-3.5-flash-lite';
  }
  return 'gemini-4-hydrogen';
}

function buildPersonaStyle(raw: RawReferenceModel): string {
  const tagline = raw.slogan || raw.description || 'Clear and helpful responses.';
  const cat = raw.category || 'general';
  return `${tagline} (Provider: ${raw.provider}, category: ${cat}).`;
}

function toModelInfo(raw: RawReferenceModel): AIModelInfo {
  const responseMode = inferResponseMode(raw);
  return {
    id: raw.id,
    name: raw.name,
    provider: raw.provider,
    description: raw.description || raw.slogan || 'No description available.',
    slogan: raw.slogan,
    category: raw.category,
    generation: raw.generation,
    contextK: Math.round((raw.contextWindow || 0) / 1000),
    maxOutputTokens: raw.maxOutputTokens,
    inputPricePerM: raw.inputPricePerM ?? 0,
    outputPricePerM: raw.outputPricePerM ?? 0,
    status: raw.isActive ? 'Active' : 'Inactive',
    capabilities: deriveCapabilities(raw),
    responseMode,
    runtimeModel: inferRuntimeModel(raw, responseMode),
    personaStyle: buildPersonaStyle(raw),
  };
}

export const MODELS_CATALOG: AIModelInfo[] = REFERENCE_MODELS.map(toModelInfo);

export const DEFAULT_MODEL_ID = 'google/gemini-3-flash-preview';
export const DEFAULT_COMPARE_SECONDARY_ID = 'openai/gpt-4o';

export interface ModelFilterOptions {
  query?: string;
  provider?: string;
  capability?: ModelCapability | 'all';
  mode?: ResponseMode | 'all';
  status?: 'Active' | 'Inactive' | 'all';
}

export function filterModels(
  models: AIModelInfo[],
  options: ModelFilterOptions,
): AIModelInfo[] {
  const query = (options.query ?? '').trim().toLowerCase();
  const provider = (options.provider ?? 'all').toLowerCase();
  const capability = options.capability ?? 'all';
  const mode = options.mode ?? 'all';
  const status = options.status ?? 'all';

  return models.filter((m) => {
    if (status !== 'all' && m.status !== status) return false;
    if (provider !== 'all' && m.provider.toLowerCase() !== provider) return false;
    if (capability !== 'all' && !m.capabilities.includes(capability)) return false;
    if (mode !== 'all' && m.responseMode !== mode) return false;
    if (query) {
      const hay =
        `${m.name} ${m.provider} ${m.description} ${m.slogan ?? ''} ${m.category ?? ''} ${m.generation ?? ''} ${m.id}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

export function getCatalogStats(models: AIModelInfo[]): {
  totalModels: number;
  activeModels: number;
  providerCount: number;
  providers: string[];
} {
  const providersSet = new Set<string>();
  let activeModels = 0;
  for (const m of models) {
    providersSet.add(m.provider);
    if (m.status === 'Active') {
      activeModels += 1;
    }
  }
  const providers = Array.from(providersSet).sort();
  return {
    totalModels: models.length,
    activeModels,
    providerCount: providers.length,
    providers,
  };
}

export function findModelById(modelId: string | undefined): AIModelInfo {
  if (modelId) {
    const found = MODELS_CATALOG.find((m) => m.id === modelId);
    if (found) return found;
  }
  return (
    MODELS_CATALOG.find((m) => m.id === DEFAULT_MODEL_ID) ?? MODELS_CATALOG[0]
  );
}

export function pickBattlePair(
  excludeIds: string[] = [],
): [AIModelInfo, AIModelInfo] {
  const baseActive = MODELS_CATALOG.filter(
    (m) => m.status === 'Active' && !m.id.includes(':'),
  );
  const pool = baseActive.filter((m) => !excludeIds.includes(m.id));
  const candidates = pool.length >= 2 ? pool : baseActive;

  const firstIdx = Math.floor(Math.random() * candidates.length);
  const first = candidates[firstIdx];

  const secondPool = candidates.filter(
    (m) => m.id !== first.id && m.provider !== first.provider,
  );
  const finalSecondPool =
    secondPool.length > 0
      ? secondPool
      : candidates.filter((m) => m.id !== first.id);

  const secondIdx = Math.floor(Math.random() * finalSecondPool.length);
  const second = finalSecondPool[secondIdx];

  return [first, second];
}

export function formatPricePerM(price: number): string {
  return `$${price.toFixed(2)}/M`;
}
