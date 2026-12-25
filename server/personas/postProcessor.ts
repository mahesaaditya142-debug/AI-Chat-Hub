import type { ResponseMode } from '../../shared/types.ts';

const FILLER_PREFIXES = [
  /^(?:tentu(?:\s+saja)?|baik|siap|oke|baiklah|dengan\s+senang\s+hati)[,!.]?\s+(?:ini\s+adalah|berikut\s+(?:adalah|ini)|saya\s+akan\s+(?:menjelaskan|membantu))[^:\n.!?]*[:.]?\s*/i,
  /^(?:pertanyaan\s+(?:yang\s+)?(?:bagus|menarik|hebat)|great\s+question|good\s+question|certainly|sure\s+thing|of\s+course|absolutely)[,!.]?\s+/i,
  /^(?:here\s+(?:is|are)|below\s+is)\s+[^:\n.!?]*[:.]?\s*/i,
];

const LATEX_SYMBOL_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\\times/g, '×'],
  [/\\div/g, '÷'],
  [/\\leq|\\le\b/g, '≤'],
  [/\\geq|\\ge\b/g, '≥'],
  [/\\approx/g, '≈'],
  [/\\neq|\\ne\b/g, '≠'],
  [/\\pm/g, '±'],
  [/\\rightarrow|\\to\b/g, '→'],
  [/\\cdot/g, '·'],
];

export interface PostProcessOptions {
  responseMode: ResponseMode;
  userPrompt?: string;
}

export function postProcessModelResponse(
  rawText: string,
  options: PostProcessOptions,
): string {
  let out = rawText.replace(/\r\n/g, '\n');

  // Preserve exact content inside fenced code blocks while normalizing prose
  const codeBlocks: string[] = [];
  out = out.replace(/```[\s\S]*?```/g, (match) => {
    const token = `__CODE_BLOCK_${codeBlocks.length}__`;
    codeBlocks.push(match);
    return token;
  });

  const wantsLatex = /\blatex\b|\bkatex\b|\bmathjax\b/i.test(
    options.userPrompt ?? '',
  );
  if (!wantsLatex) {
    for (const [pattern, replacement] of LATEX_SYMBOL_REPLACEMENTS) {
      out = out.replace(pattern, replacement);
    }
  }

  const wantsCasual =
    /\b(hai|halo|hi|hello|santai|ngobrol|basa-basi|joke|lucu|cerita)\b/i.test(
      options.userPrompt ?? '',
    );

  // Strip unnecessary filler openers in non-casual prompts
  if (!wantsCasual && options.responseMode !== 'Thinking') {
    for (const pattern of FILLER_PREFIXES) {
      out = out.replace(pattern, '');
    }
  } else if (!wantsCasual) {
    out = out.replace(
      /^(?:pertanyaan\s+(?:yang\s+)?(?:bagus|menarik|hebat)|great\s+question|good\s+question)[,!.]?\s+/i,
      '',
    );
  }

  out = out.replace(/\n{3,}/g, '\n\n').trim();

  out = out.replace(/__CODE_BLOCK_(\d+)__/g, (_m, idx) => {
    return codeBlocks[Number(idx)] ?? '';
  });

  return out;
}
