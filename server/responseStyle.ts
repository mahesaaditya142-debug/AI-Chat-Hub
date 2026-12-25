import type { AIModelInfo, ResponseMode } from '../shared/types.ts';
import { composePersonaSystemPrompt } from './personas/composer.ts';

export interface ResponseStyleParams {
  model: AIModelInfo;
  responseMode: ResponseMode;
  systemPrompt?: string;
  codeMode?: boolean;
}

export function buildModelSystemInstruction(params: ResponseStyleParams): string {
  return composePersonaSystemPrompt({
    model: params.model,
    responseMode: params.responseMode,
    systemPrompt: params.systemPrompt,
    codeMode: params.codeMode,
  });
}

export function resolveEffectiveResponseMode(
  model: Pick<AIModelInfo, 'id' | 'responseMode'>,
  defaultResponseMode: ResponseMode,
): ResponseMode {
  if (model.id.endsWith(':nitro')) return 'Fast';
  if (model.id.endsWith(':thinking')) return 'Thinking';
  if (model.id.endsWith(':reasoning')) return 'Reasoning';
  return defaultResponseMode;
}
