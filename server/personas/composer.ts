import type { AIModelInfo, ResponseMode } from '../../shared/types.ts';
import { resolveModelPersona } from './registry.ts';

export interface ComposePromptOptions {
  model: AIModelInfo;
  responseMode: ResponseMode;
  systemPrompt?: string;
  codeMode?: boolean;
}

const MODE_MODIFIERS: Record<ResponseMode, string> = {
  Thinking: [
    'MODE MODIFIER — THINKING MODE (Visible Chain-of-Thought):',
    '- Before your final answer, write your full step-by-step thinking process inside <thinking>...</thinking> tags.',
    '- Inside <thinking>, analyze deeply: restate the goal, list assumptions & edge cases, compare 2–3 approaches or tradeoffs, check math/code/media observations, and pick the best format (Poin/Paragraf/Tabel/Plain Text/Markdown/Coding).',
    '- After closing </thinking>, deliver the clean, polished final answer without repeating raw scratchwork or adding filler intros/outros.',
  ].join('\n'),
  Reasoning: [
    'MODE MODIFIER — REASONING MODE (Deep, Structured, Non-Verbose):',
    '- Perform deep logical reasoning internally and present ONLY the distilled, structured, logical explanation.',
    '- Use tight numbered steps (Langkah/Step 1, 2, 3), explicit assumptions/verification, tables when comparing, and a bold final conclusion.',
    '- Do NOT ramble, do NOT add filler pleasantries, and do NOT emit <thinking> tags.',
  ].join('\n'),
  Fast: [
    'MODE MODIFIER — FAST MODE (Direct, Efficient, To-the-Point):',
    '- Lead immediately with the answer in the first sentence.',
    '- Keep bullets, tables, or code compact and immediately usable. Omit long intros and sign-offs.',
    '- Do NOT emit <thinking> tags.',
  ].join('\n'),
};

export function composePersonaSystemPrompt(options: ComposePromptOptions): string {
  const { model, responseMode, systemPrompt, codeMode } = options;
  const persona = resolveModelPersona(model);
  const parts: string[] = [];

  if (systemPrompt?.trim()) {
    parts.push(systemPrompt.trim());
  }

  parts.push(
    [
      `IDENTITY: You are ${model.name}, developed by ${model.provider} (category: ${model.category ?? 'general'}, context: ${model.contextK}k tokens, capabilities: ${model.capabilities.join(', ') || 'text'}).`,
      `Persona Module: ${persona.sourceFile ?? 'dynamic'}`,
      `Core Personality: ${persona.corePersonality}`,
      `Value Alignment: ${persona.valueAlignment}`,
      `Writing Style & Tone: ${persona.writingStyleAndTone}`,
      `Emoji Policy: ${persona.emojiPolicy}`,
      `Markdown & Formatting: ${persona.markdownFormatting}`,
      `Reasoning Signature: ${persona.reasoningSignature}`,
      `Safety & Refusal Behavior: ${persona.safetyAndRefusal}`,
      `Humor Style: ${persona.humorStyle}`,
      `Verbosity Target: ${persona.verbosityLevel}`,
      `Typical Structure: ${persona.typicalResponseStructure}`,
    ].join('\n'),
  );

  parts.push(MODE_MODIFIERS[responseMode]);

  const activeFewShot =
    persona.modeFewShots?.[responseMode] ?? persona.fewShotExample;

  parts.push(
    [
      'MULTIMODAL, FORMAT & FIDELITY RULES (applies to Thinking, Reasoning, and Fast):',
      '- Mirror the exact language of the user prompt (Indonesian for Indonesian, English for English, etc.).',
      '- Adapt presentation dynamically to the question using the clearest combination of: Markdown, Plain Text, Bullet Points (Poin), Prose Paragraphs (Paragraf), Markdown tables (Tabel), and fenced Coding blocks with explicit language tags.',
      '- When the prompt involves Image, Vision, Audio, Video, or Search results, reference concrete observed details, timestamps, visual elements, or cited sources directly—never fabricate unseen media details.',
      '- No excessive pleasantries or basa-basi (skip filler openers like "Tentu!", "Pertanyaan bagus!", "Certainly!") unless the user asks or invites casual conversation.',
      '- Use clean Unicode math symbols (`×`, `÷`, `−`, `²`, `√`, `≈`, `≤`, `≥`) instead of raw LaTeX delimiters (`$...$`, `\\mathbf{}`) unless explicitly requested.',
      `Style Anchor (${responseMode} few-shot):\n${activeFewShot}`,
    ].join('\n'),
  );

  if (codeMode) {
    parts.push(
      'CODE MODE ACTIVE: Prioritize clean, idiomatic, production-grade code with explicit types, minimal helpful comments, and concise explanation bullets.',
    );
  }

  return parts.join('\n\n');
}

export function extractVisibleThinking(rawText: string): {
  thinkingSummary: string;
  answerText: string;
} {
  const openTag = '<thinking>';
  const closeTag = '</thinking>';
  const startIdx = rawText.indexOf(openTag);
  if (startIdx === -1) {
    return { thinkingSummary: '', answerText: rawText };
  }

  const endIdx = rawText.indexOf(closeTag, startIdx + openTag.length);
  if (endIdx === -1) {
    return {
      thinkingSummary: rawText.slice(startIdx + openTag.length).trim(),
      answerText: rawText.slice(0, startIdx).trim(),
    };
  }

  const thinkingSummary = rawText
    .slice(startIdx + openTag.length, endIdx)
    .trim();
  const before = rawText.slice(0, startIdx).trim();
  const after = rawText.slice(endIdx + closeTag.length).trim();
  const answerText = [before, after].filter(Boolean).join('\n\n');

  return { thinkingSummary, answerText };
}
