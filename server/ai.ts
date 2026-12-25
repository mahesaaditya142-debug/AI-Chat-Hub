import { GoogleGenAI } from '@google/genai';
import type {
  AIModelInfo,
  ChatAttachment,
  GeminiRuntimeModel,
  ResponseMode,
  SourceCitation,
} from '../shared/types.ts';
import { buildModelSystemInstruction } from './responseStyle.ts';
import { postProcessModelResponse } from './personas/postProcessor.ts';

function requireApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.',
    );
  }
  return apiKey;
}

function getGeminiClient(timeoutMs = 25000): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: requireApiKey(),
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: timeoutMs,
    },
  });
}

// Dedicated module-scope audio client using v1beta (required for gemini-3.5-transcribe & gemini-3.8-flash-lite-tts).
let cachedAudioAi: GoogleGenAI | null = null;
let cachedAudioKey = '';

function getAudioClient(): GoogleGenAI {
  const apiKey = requireApiKey();
  if (!cachedAudioAi || cachedAudioKey !== apiKey) {
    cachedAudioKey = apiKey;
    cachedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 45000,
      },
    });
  }
  return cachedAudioAi;
}

export interface StreamGenerationParams {
  model: AIModelInfo;
  prompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  attachments?: ChatAttachment[];
  responseMode: ResponseMode;
  systemPrompt?: string;
  codeMode?: boolean;
  searchEnabled?: boolean;
  onDelta: (text: string) => void;
  onThinking?: (summary: string) => void;
}

export interface GeneratedAudioArtifact {
  buffer: Buffer;
  mimeType: string;
  name: string;
}

export interface StreamGenerationResult {
  text: string;
  thinkingSummary: string;
  citations: SourceCitation[];
  searchUsed?: boolean;
  generatedAudio?: GeneratedAudioArtifact;
}

const AUTO_SEARCH_PATTERNS = [
  /\b(terbaru|terkini|hari ini|sekarang|saat ini|barusan|berita|kabar|update terbaru)\b/i,
  /\b(harga|kurs|nilai tukar|saham|kripto|crypto|bitcoin|cuaca|prakiraan|skor|hasil pertandingan|jadwal)\b/i,
  /\b(cari(kan)?|googling|search|browse|lookup|cek di internet|sumber web|link resmi)\b/i,
  /\b(latest|today|right now|current|breaking news|news|price|exchange rate|stock|weather|score|standings|release date)\b/i,
  /\b(siapa (pemenang|presiden|juara|ceo)|who (won|is the current))\b/i,
  /\b(2026|2027)\b/,
];

const AUTO_TTS_PATTERNS = [
  /\b(bacakan|baca(kan)? ini|ubah ke audio|jadikan audio|buat(kan)? (audio|suara|voice|tts)|suara ai|keluarkan suara)\b/i,
  /\b(read aloud|read this aloud|convert to audio|text[- ]to[- ]speech|\btts\b|speak this|say this out loud|generate voice)\b/i,
];

const TRANSCRIBE_PATTERNS = [
  /\b(transkrip(si)?|tulis ulang audio|ketik ulang|apa isi (audio|rekaman|suara)|terjemahkan (audio|rekaman|suara))\b/i,
  /\b(transcribe|transcription|speech[- ]to[- ]text|what does this audio say|write out the audio)\b/i,
];

const INDONESIAN_HINT_REGEX =
  /\b(yang|dan|atau|untuk|dengan|dari|pada|ini|itu|adalah|bisa|tidak|sudah|akan|dalam|sebagai|karena|atau|jika|cara|apa|bagaimana|mengapa|kapan|dimana|siapa)\b/i;

export function shouldAutoEnableSearch(prompt: string): boolean {
  const trimmed = prompt.trim();
  if (!trimmed) return false;
  return AUTO_SEARCH_PATTERNS.some((re) => re.test(trimmed));
}

export function shouldAutoEnableTts(prompt: string): boolean {
  const trimmed = prompt.trim();
  if (!trimmed) return false;
  return AUTO_TTS_PATTERNS.some((re) => re.test(trimmed));
}

export function shouldTranscribeAudio(prompt: string, hasAudio: boolean): boolean {
  if (!hasAudio) return false;
  const trimmed = prompt.trim();
  if (!trimmed) return true;
  return TRANSCRIBE_PATTERNS.some((re) => re.test(trimmed));
}

export function stripMarkdownForSpeech(rawText: string, maxChars = 2200): string {
  const stripped = rawText
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' (kode dilewati) ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>|]+/g, ' ')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length <= maxChars) return stripped;
  const sliced = stripped.slice(0, maxChars);
  const lastPeriod = Math.max(sliced.lastIndexOf('.'), sliced.lastIndexOf('!'), sliced.lastIndexOf('?'));
  return lastPeriod > maxChars * 0.6 ? sliced.slice(0, lastPeriod + 1) : `${sliced}...`;
}

export function detectSpeechLanguage(text: string): 'id-ID' | 'en-US' {
  return INDONESIAN_HINT_REGEX.test(text) ? 'id-ID' : 'en-US';
}

export async function transcribeAudioBase64(
  dataBase64: string,
  mimeType: string,
): Promise<string> {
  const rawBase64 = dataBase64.includes(',')
    ? dataBase64.slice(dataBase64.indexOf(',') + 1)
    : dataBase64;
  const safeMime = (mimeType.split(';')[0]?.trim().toLowerCase() || 'audio/mp3');
  const audioAi = getAudioClient();
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: rawBase64,
        mime_type: safeMime,
      },
      {
        type: 'text',
        text: 'Transcribe this audio accurately in its original language.',
      },
    ],
    store: false,
  });
  return (interaction.output_text ?? '').trim();
}

export async function synthesizeSpeechWav(
  text: string,
  preferredLang?: 'id-ID' | 'en-US',
): Promise<GeneratedAudioArtifact> {
  const spokenText = stripMarkdownForSpeech(text);
  if (!spokenText) {
    throw new Error('Tidak ada teks yang dapat dibacakan.');
  }
  const language = preferredLang ?? detectSpeechLanguage(spokenText);
  const audioAi = getAudioClient();
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: spokenText,
        annotations: [
          {
            type: 'speech_metadata',
            style:
              language === 'id-ID'
                ? 'Clear, natural Indonesian narrator'
                : 'Clear, natural narrator',
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language,
          voice: 'Kore',
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('Audio output was empty.');
  }

  return {
    buffer: Buffer.from(audio.data, 'base64'),
    mimeType: 'audio/wav',
    name: `ai-speech-${Date.now()}.wav`,
  };
}

function buildSystemInstruction(params: StreamGenerationParams): string {
  return buildModelSystemInstruction({
    model: params.model,
    responseMode: params.responseMode,
    systemPrompt: params.systemPrompt,
    codeMode: params.codeMode,
  });
}

function mapThinkingLevel(mode: ResponseMode): 'low' | 'medium' | 'high' {
  if (mode === 'Fast') return 'low';
  if (mode === 'Thinking') return 'medium';
  return 'high';
}

function formatConversationPrompt(
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  currentPrompt: string,
): string {
  if (history.length === 0) return currentPrompt;
  const recent = history.slice(-12);
  const transcript = recent
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n\n');
  return `Previous conversation:\n${transcript}\n\nUser: ${currentPrompt}`;
}

function isTransientAvailabilityError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: number }).status;
  const msg = (err as { message?: string }).message ?? '';
  return (
    status === 503 ||
    status === 429 ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('timed out') ||
    msg.includes('TimeoutError') ||
    msg.includes('FIRST_TOKEN_TIMEOUT')
  );
}

async function runSingleStream(
  runtimeModel: GeminiRuntimeModel,
  params: StreamGenerationParams,
  input:
    | string
    | Array<
        | { type: 'text'; text: string }
        | {
            type: 'image' | 'audio' | 'video' | 'document';
            mime_type: string;
            data: string;
          }
      >,
  systemInstruction: string,
  options: {
    searchEnabled: boolean;
    hasMultimodal: boolean;
    firstTokenTimeoutMs?: number;
  },
): Promise<StreamGenerationResult> {
  const httpTimeoutMs =
    options.hasMultimodal || options.searchEnabled || params.responseMode !== 'Fast'
      ? 45000
      : 25000;
  const ai = getGeminiClient(httpTimeoutMs);

  const tools = options.searchEnabled
    ? [{ type: 'google_search' as const }]
    : undefined;

  const generationConfig: { thinking_level?: 'low' | 'medium' | 'high' } = {};
  if (runtimeModel !== 'gemini-3.5-flash-lite') {
    generationConfig.thinking_level = mapThinkingLevel(params.responseMode);
  }

  let cancelled = false;
  let receivedFirstDelta = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const streamTask = (async (): Promise<StreamGenerationResult> => {
    const stream = await ai.interactions.create({
      model: runtimeModel,
      input,
      system_instruction: systemInstruction,
      ...(Object.keys(generationConfig).length > 0
        ? { generation_config: generationConfig }
        : {}),
      ...(tools ? { tools } : {}),
      stream: true,
      store: false,
    });

    let fullText = '';
    let thinkingSummary = '';
    const citationMap = new Map<string, SourceCitation>();

    // Stream-safe Chain-of-Thought extractor for Thinking Mode
    const parseThinkingTags = params.responseMode === 'Thinking';
    let rawStreamBuffer = '';
    let emittedAnswerLen = 0;
    let emittedThinkingLen = 0;

    const flushVisibleBuffers = (finalFlush = false) => {
      if (!parseThinkingTags) return;
      const openTag = '<thinking>';
      const closeTag = '</thinking>';
      const openIdx = rawStreamBuffer.indexOf(openTag);

      if (openIdx === -1) {
        // Hold back only if buffer might end with partial '<thinking>' prefix
        if (!finalFlush && rawStreamBuffer.length < openTag.length) return;
        if (
          !finalFlush &&
          '<thinking>'.startsWith(rawStreamBuffer.trimStart().slice(0, openTag.length))
        ) {
          return;
        }
        const safeText = rawStreamBuffer.slice(emittedAnswerLen);
        if (safeText) {
          emittedAnswerLen = rawStreamBuffer.length;
          fullText += safeText;
          params.onDelta(safeText);
        }
        return;
      }

      const closeIdx = rawStreamBuffer.indexOf(closeTag, openIdx + openTag.length);
      if (closeIdx === -1) {
        const inner = rawStreamBuffer.slice(openIdx + openTag.length).trimStart();
        if (inner.length > emittedThinkingLen) {
          emittedThinkingLen = inner.length;
          thinkingSummary = inner;
          params.onThinking?.(thinkingSummary);
        }
        if (finalFlush) {
          thinkingSummary = inner.trim();
        }
        return;
      }

      const finalInner = rawStreamBuffer.slice(openIdx + openTag.length, closeIdx).trim();
      if (finalInner && finalInner !== thinkingSummary) {
        thinkingSummary = finalInner;
        params.onThinking?.(thinkingSummary);
      }

      const afterClose = rawStreamBuffer
        .slice(closeIdx + closeTag.length)
        .replace(/^\s+/, '');
      if (afterClose.length > emittedAnswerLen) {
        const chunk = afterClose.slice(emittedAnswerLen);
        emittedAnswerLen = afterClose.length;
        fullText += chunk;
        params.onDelta(chunk);
      }
    };

    for await (const event of stream) {
      if (cancelled) break;
      if (event.event_type === 'step.delta') {
        if (event.delta?.type === 'text' && event.delta.text) {
          if (!receivedFirstDelta) {
            receivedFirstDelta = true;
            if (timer) {
              clearTimeout(timer);
              timer = undefined;
            }
          }
          if (parseThinkingTags) {
            rawStreamBuffer += event.delta.text;
            flushVisibleBuffers(false);
          } else {
            fullText += event.delta.text;
            params.onDelta(event.delta.text);
          }
        } else if (event.delta?.type === 'thought_summary') {
          const content = (
            event.delta as { content?: { type?: string; text?: string } }
          ).content;
          if (content?.type === 'text' && content.text) {
            thinkingSummary += content.text;
            params.onThinking?.(thinkingSummary);
          }
        }
      } else if (event.event_type === 'interaction.completed') {
        const steps = event.interaction?.steps ?? [];
        for (const step of steps) {
          if (step.type === 'model_output') {
            for (const block of step.content ?? []) {
              if (block.type === 'text') {
                for (const ann of block.annotations ?? []) {
                  if (ann.type === 'url_citation' && ann.url) {
                    citationMap.set(ann.url, {
                      url: ann.url,
                      title: ann.title,
                    });
                  }
                }
              }
            }
          } else if (step.type === 'thought' && !thinkingSummary) {
            const summaryText = (step.summary ?? [])
              .filter(
                (c): c is { type: 'text'; text: string } =>
                  c.type === 'text' && typeof c.text === 'string',
              )
              .map((c) => c.text)
              .join('');
            if (summaryText) {
              thinkingSummary = summaryText;
            }
          }
        }
      }
    }

    if (parseThinkingTags) {
      flushVisibleBuffers(true);
    }

    const cleanedText = postProcessModelResponse(fullText, {
      responseMode: params.responseMode,
      userPrompt: params.prompt,
    });

    return {
      text: cleanedText,
      thinkingSummary,
      citations: Array.from(citationMap.values()),
      searchUsed: options.searchEnabled,
    };
  })();

  if (!options.firstTokenTimeoutMs) {
    return streamTask;
  }

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      if (!receivedFirstDelta) {
        cancelled = true;
        reject(new Error('FIRST_TOKEN_TIMEOUT'));
      }
    }, options.firstTokenTimeoutMs);
  });

  // Prevent unhandled rejection if the timed-out background stream rejects later
  streamTask.catch(() => {});

  try {
    return await Promise.race([streamTask, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
  }
}

export async function streamModelResponse(
  params: StreamGenerationParams,
): Promise<StreamGenerationResult> {
  const attachments = params.attachments ?? [];
  const hasMultimodal = attachments.length > 0;
  const hasAudio = attachments.some((a) => a.kind === 'audio');
  const effectiveSearchEnabled =
    Boolean(params.searchEnabled) || shouldAutoEnableSearch(params.prompt);

  // Run dedicated transcription model when user uploads audio for transcription or without a prompt
  const transcripts: string[] = [];
  if (hasAudio && shouldTranscribeAudio(params.prompt, hasAudio)) {
    for (const att of attachments.filter((a) => a.kind === 'audio').slice(0, 2)) {
      try {
        const transcript = await transcribeAudioBase64(att.dataBase64, att.mimeType);
        if (transcript) {
          transcripts.push(`[Transkrip ${att.name}]:\n${transcript}`);
        }
      } catch {
        // Non-fatal: model will still receive the raw audio block directly
      }
    }
  }

  const promptWithTranscript =
    transcripts.length > 0
      ? `${params.prompt || 'Tolong analisis dan rangkum isi audio berikut.'}\n\n${transcripts.join('\n\n')}`
      : params.prompt;

  const fullPrompt = formatConversationPrompt(params.history, promptWithTranscript);
  const systemInstruction = buildSystemInstruction(params);

  let input:
    | string
    | Array<
        | { type: 'text'; text: string }
        | {
            type: 'image' | 'audio' | 'video' | 'document';
            mime_type: string;
            data: string;
          }
      > = fullPrompt;

  if (hasMultimodal) {
    const blocks: Array<
      | { type: 'text'; text: string }
      | {
          type: 'image' | 'audio' | 'video' | 'document';
          mime_type: string;
          data: string;
        }
    > = [];

    for (const att of attachments) {
      const rawBase64 = att.dataBase64.includes(',')
        ? att.dataBase64.slice(att.dataBase64.indexOf(',') + 1)
        : att.dataBase64;
      const cleanMime = att.mimeType.split(';')[0]?.trim().toLowerCase() || '';
      if (att.kind === 'image' || att.kind === 'audio' || att.kind === 'video') {
        blocks.push({
          type: att.kind,
          mime_type:
            cleanMime ||
            (att.kind === 'image'
              ? 'image/png'
              : att.kind === 'audio'
                ? 'audio/mp3'
                : 'video/mp4'),
          data: rawBase64,
        });
      } else {
        blocks.push({
          type: 'document',
          mime_type: cleanMime || 'application/pdf',
          data: rawBase64,
        });
      }
    }

    blocks.push({
      type: 'text',
      text: fullPrompt || 'Please inspect and describe the attached file(s) clearly.',
    });
    input = blocks;
  }

  // Always prefer the flagship multimodal runtime for attachments or search grounding
  const primaryRuntime: GeminiRuntimeModel =
    params.responseMode === 'Fast' && !effectiveSearchEnabled && !hasMultimodal
      ? 'gemini-3.5-flash-lite'
      : params.model.runtimeModel;

  const firstTokenTimeoutMs =
    primaryRuntime === 'gemini-3.5-flash-lite'
      ? undefined
      : hasMultimodal || effectiveSearchEnabled
        ? 18000
        : 12000;

  let result: StreamGenerationResult;
  try {
    result = await runSingleStream(
      primaryRuntime,
      params,
      input,
      systemInstruction,
      {
        searchEnabled: effectiveSearchEnabled,
        hasMultimodal,
        firstTokenTimeoutMs,
      },
    );
  } catch (err) {
    if (
      primaryRuntime !== 'gemini-3.5-flash-lite' &&
      isTransientAvailabilityError(err)
    ) {
      try {
        result = await runSingleStream(
          'gemini-3.5-flash-lite',
          params,
          input,
          systemInstruction,
          {
            searchEnabled: effectiveSearchEnabled,
            hasMultimodal,
          },
        );
      } catch (fallbackErr) {
        if (effectiveSearchEnabled && isTransientAvailabilityError(fallbackErr)) {
          result = await runSingleStream(
            'gemini-3.5-flash-lite',
            params,
            input,
            systemInstruction,
            {
              searchEnabled: false,
              hasMultimodal,
            },
          );
        } else {
          throw fallbackErr;
        }
      }
    } else if (effectiveSearchEnabled && isTransientAvailabilityError(err)) {
      result = await runSingleStream(
        'gemini-3.5-flash-lite',
        params,
        input,
        systemInstruction,
        {
          searchEnabled: false,
          hasMultimodal,
        },
      );
    } else {
      throw err;
    }
  }

  // Automatically synthesize real playable WAV audio if user explicitly asked for speech/TTS
  if (result.text && shouldAutoEnableTts(params.prompt)) {
    try {
      result.generatedAudio = await synthesizeSpeechWav(result.text);
    } catch {
      // Non-fatal: still return the complete text response
    }
  }

  return result;
}
