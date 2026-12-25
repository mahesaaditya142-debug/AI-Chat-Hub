import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import {
  DEFAULT_MODEL_ID,
  MODELS_CATALOG,
  filterModels,
  findModelById,
  getCatalogStats,
  pickBattlePair,
} from '../shared/modelsCatalog.ts';
import type {
  BattleStatsEntry,
  ChatAttachment,
  ChatMessageRecord,
  ConversationMode,
  ConversationRecord,
  MessageMediaItem,
  ModelCapability,
  ResponseMode,
  UserSettings,
} from '../shared/types.ts';
import { streamModelResponse, synthesizeSpeechWav } from './ai.ts';
import { resolveMediaFile, saveAttachmentToDisk, saveMediaBuffer } from './media.ts';
import {
  extractBearerUser,
  hashPassword,
  resolveOwnerId,
  sanitizeGuestClientId,
  signAuthToken,
  verifyPassword,
} from './auth.ts';
import {
  buildCanonicalPairKey,
  checkRateLimitCount,
  detectSuspiciousVotePattern,
  determineVoterWeight,
  hashIpAddress,
} from './antiManipulation.ts';
import { db } from './db.ts';
import { registerLeaderboardAndAdminRoutes } from './leaderboardRoutes.ts';

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  created_at: string;
}

interface ConversationRow {
  id: string;
  owner_id: string;
  mode: ConversationMode;
  title: string;
  model_id: string;
  secondary_model_id: string | null;
  battle_vote: 'A' | 'B' | 'tie' | 'both_bad' | null;
  battle_revealed: number;
  created_at: string;
  updated_at: string;
  message_count?: number;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  slot: 'main' | 'modelA' | 'modelB';
  model_id: string | null;
  model_name: string | null;
  content: string;
  thinking_summary: string | null;
  citations_json: string | null;
  attachments_json: string | null;
  media_json: string | null;
  created_at: string;
}

interface SettingsRow {
  owner_id: string;
  default_model_id: string;
  default_response_mode: ResponseMode;
  default_system_prompt: string;
  updated_at: string;
}

const VALID_MODES = new Set<ResponseMode>(['Fast', 'Thinking', 'Reasoning']);

function migrateGuestDataToUser(guestClientId: string | null, userId: string): void {
  if (!guestClientId) return;
  const guestOwner = `guest:${guestClientId}`;
  const userOwner = `user:${userId}`;

  db.prepare(
    'UPDATE conversations SET owner_id = ? WHERE owner_id = ?',
  ).run(userOwner, guestOwner);

  db.prepare(
    'UPDATE battle_votes SET owner_id = ? WHERE owner_id = ?',
  ).run(userOwner, guestOwner);

  const existingUserSettings = db
    .prepare('SELECT owner_id FROM user_settings WHERE owner_id = ?')
    .get(userOwner);

  if (!existingUserSettings) {
    db.prepare(
      'UPDATE user_settings SET owner_id = ? WHERE owner_id = ?',
    ).run(userOwner, guestOwner);
  }
}

function getOwnerSettings(ownerId: string): UserSettings {
  const row = db
    .prepare('SELECT * FROM user_settings WHERE owner_id = ?')
    .get(ownerId) as SettingsRow | undefined;

  if (!row) {
    return {
      defaultModelId: DEFAULT_MODEL_ID,
      defaultResponseMode: 'Fast',
      defaultSystemPrompt: '',
    };
  }

  return {
    defaultModelId: row.default_model_id,
    defaultResponseMode: VALID_MODES.has(row.default_response_mode)
      ? row.default_response_mode
      : 'Fast',
    defaultSystemPrompt: row.default_system_prompt,
  };
}

function buildConversationTitle(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New Conversation';
  return cleaned.length > 64 ? `${cleaned.slice(0, 61)}...` : cleaned;
}

function sanitizeAttachments(raw: unknown): ChatAttachment[] {
  if (!Array.isArray(raw)) return [];
  const list: ChatAttachment[] = [];
  for (const item of raw.slice(0, 4)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.slice(0, 120) : 'attachment';
    const mimeType =
      typeof obj.mimeType === 'string'
        ? obj.mimeType.slice(0, 100)
        : 'application/octet-stream';
    const kind =
      obj.kind === 'image' ||
      obj.kind === 'video' ||
      obj.kind === 'audio' ||
      obj.kind === 'document'
        ? obj.kind
        : 'document';
    const dataBase64 = typeof obj.dataBase64 === 'string' ? obj.dataBase64 : '';
    const sizeBytes = typeof obj.sizeBytes === 'number' ? obj.sizeBytes : 0;
    if (!dataBase64 || dataBase64.length > 14_000_000) continue;
    list.push({
      id: typeof obj.id === 'string' ? obj.id : crypto.randomUUID(),
      name,
      mimeType,
      kind,
      sizeBytes,
      dataBase64,
    });
  }
  return list;
}

function toConversationRecord(row: ConversationRow): ConversationRecord {
  return {
    id: row.id,
    mode: row.mode,
    title: row.title,
    modelId: row.model_id,
    secondaryModelId: row.secondary_model_id ?? undefined,
    battleVote: row.battle_vote ?? null,
    battleRevealed: row.battle_revealed === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: row.message_count,
  };
}

function toMessageRecord(
  row: MessageRow,
  maskBattleIdentity: boolean,
): ChatMessageRecord {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    slot: row.slot,
    modelId: maskBattleIdentity ? undefined : (row.model_id ?? undefined),
    modelName: maskBattleIdentity
      ? row.slot === 'modelA'
        ? 'Model A'
        : row.slot === 'modelB'
          ? 'Model B'
          : undefined
      : (row.model_name ?? undefined),
    content: row.content,
    thinkingSummary: row.thinking_summary ?? undefined,
    citations: row.citations_json ? JSON.parse(row.citations_json) : undefined,
    attachments: row.attachments_json
      ? JSON.parse(row.attachments_json)
      : undefined,
    media: row.media_json ? JSON.parse(row.media_json) : undefined,
    createdAt: row.created_at,
  };
}

function persistAttachmentsMeta(attachments: ChatAttachment[]): MessageMediaItem[] {
  return attachments.map((att) => {
    try {
      return saveAttachmentToDisk(att);
    } catch {
      return {
        name: att.name,
        mimeType: att.mimeType,
        kind: att.kind,
      };
    }
  });
}

function persistGeneratedAudio(
  generatedAudio?: { buffer: Buffer; mimeType: string; name: string },
): MessageMediaItem[] {
  if (!generatedAudio) return [];
  try {
    return [
      saveMediaBuffer(
        generatedAudio.buffer,
        generatedAudio.mimeType,
        generatedAudio.name,
        'audio',
      ),
    ];
  } catch {
    return [];
  }
}

function initSse(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
}

function sendSse(res: Response, event: string, data: unknown): void {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function getBattleLeaderboard(): BattleStatsEntry[] {
  const rows = db
    .prepare('SELECT model_a_id, model_b_id, winner FROM battle_votes')
    .all() as Array<{ model_a_id: string; model_b_id: string; winner: string }>;

  const map = new Map<string, { wins: number; losses: number; ties: number }>();

  const ensure = (id: string) => {
    let entry = map.get(id);
    if (!entry) {
      entry = { wins: 0, losses: 0, ties: 0 };
      map.set(id, entry);
    }
    return entry;
  };

  for (const row of rows) {
    const a = ensure(row.model_a_id);
    const b = ensure(row.model_b_id);
    if (row.winner === 'A') {
      a.wins += 1;
      b.losses += 1;
    } else if (row.winner === 'B') {
      b.wins += 1;
      a.losses += 1;
    } else {
      a.ties += 1;
      b.ties += 1;
    }
  }

  const list: BattleStatsEntry[] = [];
  for (const [modelId, counts] of map.entries()) {
    const info = findModelById(modelId);
    const total = counts.wins + counts.losses + counts.ties;
    list.push({
      modelId,
      modelName: info.name,
      provider: info.provider,
      wins: counts.wins,
      losses: counts.losses,
      ties: counts.ties,
      total,
      winRate: total > 0 ? Math.round((counts.wins / total) * 100) : 0,
    });
  }

  return list.sort((x, y) => y.wins - x.wins || y.winRate - x.winRate);
}

export function registerApiRoutes(app: Express): void {
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Serve persisted uploaded attachments and AI-generated media safely
  app.get('/api/media/:id', (req, res) => {
    const resolved = resolveMediaFile(req.params.id);
    if (!resolved) {
      res.status(404).json({ error: 'Media not found.' });
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved.filePath);
  });

  // On-demand Text-to-Speech (TTS) audio generation for any assistant message
  app.post('/api/media/tts', async (req: Request, res: Response) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const messageId =
      typeof req.body?.messageId === 'string' ? req.body.messageId.trim() : '';

    if (!text) {
      res.status(400).json({ error: 'Text is required for audio synthesis.' });
      return;
    }

    try {
      const generated = await synthesizeSpeechWav(text);
      const saved = saveMediaBuffer(
        generated.buffer,
        generated.mimeType,
        generated.name,
        'audio',
      );

      if (messageId) {
        const ownerId = resolveOwnerId(req);
        const msgRow = db
          .prepare(
            `SELECT m.id, m.media_json
             FROM messages m
             JOIN conversations c ON c.id = m.conversation_id
             WHERE m.id = ? AND c.owner_id = ?`,
          )
          .get(messageId, ownerId) as
          | { id: string; media_json: string | null }
          | undefined;

        if (msgRow) {
          const existingMedia: MessageMediaItem[] = msgRow.media_json
            ? JSON.parse(msgRow.media_json)
            : [];
          const nextMedia = [...existingMedia, saved];
          db.prepare('UPDATE messages SET media_json = ? WHERE id = ?').run(
            JSON.stringify(nextMedia),
            msgRow.id,
          );
        }
      }

      res.json({ media: saved });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to synthesize speech audio.';
      res.status(500).json({ error: message });
    }
  });

  // Models catalog endpoint
  app.get('/api/models', (req, res) => {
    const query = typeof req.query.query === 'string' ? req.query.query : '';
    const provider =
      typeof req.query.provider === 'string' ? req.query.provider : 'all';
    const capability =
      typeof req.query.capability === 'string'
        ? (req.query.capability as ModelCapability | 'all')
        : 'all';
    const mode =
      typeof req.query.mode === 'string'
        ? (req.query.mode as ResponseMode | 'all')
        : 'all';
    const status =
      req.query.status === 'Active' || req.query.status === 'Inactive'
        ? req.query.status
        : 'all';

    const filtered = filterModels(MODELS_CATALOG, {
      query,
      provider,
      capability,
      mode,
      status,
    });

    res.json({
      models: filtered,
      stats: getCatalogStats(MODELS_CATALOG),
    });
  });

  // Auth endpoints
  app.get('/api/auth/me', (req, res) => {
    const tokenUser = extractBearerUser(req);
    if (!tokenUser) {
      res.json({ user: null });
      return;
    }
    const row = db
      .prepare('SELECT id, email, display_name, created_at FROM users WHERE id = ?')
      .get(tokenUser.userId) as Omit<UserRow, 'password_hash'> | undefined;

    if (!row) {
      res.json({ user: null });
      return;
    }

    res.json({
      user: {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        createdAt: row.created_at,
      },
    });
  });

  app.post('/api/auth/register', (req, res) => {
    const emailRaw =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';
    const displayNameRaw =
      typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res
        .status(400)
        .json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(emailRaw) as { id: string } | undefined;

    if (existing) {
      res.status(409).json({
        error: 'An account with this email already exists. Please sign in instead.',
      });
      return;
    }

    const userId = crypto.randomUUID();
    const displayName = displayNameRaw || emailRaw.split('@')[0] || 'User';
    const createdAt = new Date().toISOString();
    const passwordHash = hashPassword(password);

    db.prepare(
      'INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(userId, emailRaw, passwordHash, displayName.slice(0, 60), createdAt);

    const guestId = sanitizeGuestClientId(req.header('x-client-id'));
    migrateGuestDataToUser(guestId, userId);

    const token = signAuthToken(userId, emailRaw);
    res.status(201).json({
      token,
      user: {
        id: userId,
        email: emailRaw,
        displayName,
        createdAt,
      },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const emailRaw =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';

    if (!emailRaw || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(emailRaw) as UserRow | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const guestId = sanitizeGuestClientId(req.header('x-client-id'));
    migrateGuestDataToUser(guestId, row.id);

    const token = signAuthToken(row.id, row.email);
    res.json({
      token,
      user: {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        createdAt: row.created_at,
      },
    });
  });

  app.post('/api/auth/forgot-password', (req, res) => {
    const emailRaw =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    res.json({
      ok: true,
      message:
        'If an account exists for that email, recovery instructions have been queued.',
    });
  });

  // Settings endpoints
  app.get('/api/settings', (req, res) => {
    const ownerId = resolveOwnerId(req);
    res.json({ settings: getOwnerSettings(ownerId) });
  });

  app.put('/api/settings', (req, res) => {
    const ownerId = resolveOwnerId(req);
    const defaultModelId =
      typeof req.body?.defaultModelId === 'string'
        ? findModelById(req.body.defaultModelId).id
        : DEFAULT_MODEL_ID;
    const defaultResponseMode: ResponseMode = VALID_MODES.has(
      req.body?.defaultResponseMode,
    )
      ? req.body.defaultResponseMode
      : 'Fast';
    const defaultSystemPrompt =
      typeof req.body?.defaultSystemPrompt === 'string'
        ? req.body.defaultSystemPrompt.slice(0, 4000)
        : '';

    const updatedAt = new Date().toISOString();

    db.prepare(
      `INSERT INTO user_settings (owner_id, default_model_id, default_response_mode, default_system_prompt, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(owner_id) DO UPDATE SET
         default_model_id = excluded.default_model_id,
         default_response_mode = excluded.default_response_mode,
         default_system_prompt = excluded.default_system_prompt,
         updated_at = excluded.updated_at`,
    ).run(
      ownerId,
      defaultModelId,
      defaultResponseMode,
      defaultSystemPrompt,
      updatedAt,
    );

    res.json({
      settings: {
        defaultModelId,
        defaultResponseMode,
        defaultSystemPrompt,
      },
    });
  });

  // History endpoints
  app.get('/api/history', (req, res) => {
    const ownerId = resolveOwnerId(req);
    const rows = db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c
         WHERE c.owner_id = ?
         ORDER BY c.updated_at DESC
         LIMIT 100`,
      )
      .all(ownerId) as unknown as ConversationRow[];

    res.json({
      conversations: rows.map((row) => {
        const record = toConversationRecord(row);
        if (record.mode === 'battle' && !record.battleRevealed) {
          record.modelId = 'anonymous-a';
          record.secondaryModelId = 'anonymous-b';
        }
        return record;
      }),
    });
  });

  app.get('/api/history/:id', (req, res) => {
    const ownerId = resolveOwnerId(req);
    const convRow = db
      .prepare('SELECT * FROM conversations WHERE id = ? AND owner_id = ?')
      .get(req.params.id, ownerId) as ConversationRow | undefined;

    if (!convRow) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const maskBattle = convRow.mode === 'battle' && convRow.battle_revealed === 0;
    const msgRows = db
      .prepare(
        'SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC',
      )
      .all(convRow.id) as unknown as MessageRow[];

    const conversation = toConversationRecord(convRow);
    if (maskBattle) {
      conversation.modelId = 'anonymous-a';
      conversation.secondaryModelId = 'anonymous-b';
    }

    res.json({
      conversation,
      messages: msgRows.map((m) => toMessageRecord(m, maskBattle)),
    });
  });

  app.delete('/api/history/:id', (req, res) => {
    const ownerId = resolveOwnerId(req);
    const result = db
      .prepare('DELETE FROM conversations WHERE id = ? AND owner_id = ?')
      .run(req.params.id, ownerId);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/history', (req, res) => {
    const ownerId = resolveOwnerId(req);
    db.prepare('DELETE FROM conversations WHERE owner_id = ?').run(ownerId);
    res.json({ ok: true });
  });

  // Direct Chat SSE stream
  app.post('/api/chat/stream', async (req: Request, res: Response) => {
    const ownerId = resolveOwnerId(req);
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const attachments = sanitizeAttachments(req.body?.attachments);

    if (!prompt && attachments.length === 0) {
      res.status(400).json({ error: 'Message prompt or attachment is required.' });
      return;
    }

    const settings = getOwnerSettings(ownerId);
    const model = findModelById(
      typeof req.body?.modelId === 'string'
        ? req.body.modelId
        : settings.defaultModelId,
    );
    const responseMode: ResponseMode = VALID_MODES.has(req.body?.responseMode)
      ? req.body.responseMode
      : model.responseMode || settings.defaultResponseMode;
    const codeMode = Boolean(req.body?.codeMode);
    const searchEnabled = Boolean(req.body?.searchEnabled);
    const requestedConvId =
      typeof req.body?.conversationId === 'string' ? req.body.conversationId : '';

    let conversationId = requestedConvId;
    const now = new Date().toISOString();

    if (conversationId) {
      const existing = db
        .prepare('SELECT id FROM conversations WHERE id = ? AND owner_id = ?')
        .get(conversationId, ownerId) as { id: string } | undefined;
      if (!existing) {
        conversationId = '';
      }
    }

    if (!conversationId) {
      conversationId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO conversations (id, owner_id, mode, title, model_id, created_at, updated_at)
         VALUES (?, ?, 'chat', ?, ?, ?, ?)`,
      ).run(
        conversationId,
        ownerId,
        buildConversationTitle(prompt || attachments[0]?.name || 'Multimodal Chat'),
        model.id,
        now,
        now,
      );
    } else {
      db.prepare(
        'UPDATE conversations SET model_id = ?, updated_at = ? WHERE id = ?',
      ).run(model.id, now, conversationId);
    }

    const priorRows = db
      .prepare(
        `SELECT role, content FROM messages
         WHERE conversation_id = ? AND slot = 'main'
         ORDER BY created_at ASC`,
      )
      .all(conversationId) as Array<{ role: 'user' | 'assistant'; content: string }>;

    const userMsgId = crypto.randomUUID();
    const attMeta = persistAttachmentsMeta(attachments);

    db.prepare(
      `INSERT INTO messages (id, conversation_id, role, slot, content, attachments_json, created_at)
       VALUES (?, ?, 'user', 'main', ?, ?, ?)`,
    ).run(
      userMsgId,
      conversationId,
      prompt || `Attached: ${attachments.map((a) => a.name).join(', ')}`,
      attMeta.length > 0 ? JSON.stringify(attMeta) : null,
      now,
    );

    initSse(res);
    sendSse(res, 'meta', {
      conversationId,
      userMessageId: userMsgId,
      userAttachments: attMeta,
      modelId: model.id,
      modelName: model.name,
    });

    try {
      const result = await streamModelResponse({
        model,
        prompt,
        history: priorRows,
        attachments,
        responseMode,
        systemPrompt: settings.defaultSystemPrompt,
        codeMode,
        searchEnabled,
        onDelta: (deltaText) => {
          sendSse(res, 'delta', { slot: 'main', text: deltaText });
        },
        onThinking: (summary) => {
          sendSse(res, 'thinking', { slot: 'main', summary });
        },
      });

      const assistantMsgId = crypto.randomUUID();
      const finishedAt = new Date().toISOString();
      const assistantMedia = persistGeneratedAudio(result.generatedAudio);

      db.prepare(
        `INSERT INTO messages (id, conversation_id, role, slot, model_id, model_name, content, thinking_summary, citations_json, media_json, created_at)
         VALUES (?, ?, 'assistant', 'main', ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        assistantMsgId,
        conversationId,
        model.id,
        model.name,
        result.text || 'No response generated.',
        result.thinkingSummary || null,
        result.citations.length > 0 ? JSON.stringify(result.citations) : null,
        assistantMedia.length > 0 ? JSON.stringify(assistantMedia) : null,
        finishedAt,
      );

      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(
        finishedAt,
        conversationId,
      );

      sendSse(res, 'done', {
        conversationId,
        messageId: assistantMsgId,
        citations: result.citations,
        thinkingSummary: result.thinkingSummary,
        media: assistantMedia,
        searchUsed: result.searchUsed,
      });
      res.end();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to generate AI response.';
      sendSse(res, 'error', { message });
      res.end();
    }
  });

  // Battle Arena SSE stream (anonymous dual models)
  app.post('/api/battle/stream', async (req: Request, res: Response) => {
    const ownerId = resolveOwnerId(req);
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const attachments = sanitizeAttachments(req.body?.attachments);

    if (!prompt && attachments.length === 0) {
      res.status(400).json({ error: 'Prompt or attachment is required.' });
      return;
    }

    const settings = getOwnerSettings(ownerId);
    const codeMode = Boolean(req.body?.codeMode);
    const searchEnabled = Boolean(req.body?.searchEnabled);
    const requestedConvId =
      typeof req.body?.conversationId === 'string' ? req.body.conversationId : '';

    let conversationRow: ConversationRow | undefined;
    if (requestedConvId) {
      conversationRow = db
        .prepare(
          "SELECT * FROM conversations WHERE id = ? AND owner_id = ? AND mode = 'battle'",
        )
        .get(requestedConvId, ownerId) as ConversationRow | undefined;
    }

    const now = new Date().toISOString();
    let conversationId = conversationRow?.id ?? '';
    let modelA = conversationRow
      ? findModelById(conversationRow.model_id)
      : undefined;
    let modelB = conversationRow?.secondary_model_id
      ? findModelById(conversationRow.secondary_model_id)
      : undefined;

    if (!conversationId || !modelA || !modelB) {
      const [pickedA, pickedB] = pickBattlePair();
      modelA = pickedA;
      modelB = pickedB;
      conversationId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO conversations (id, owner_id, mode, title, model_id, secondary_model_id, battle_revealed, created_at, updated_at)
         VALUES (?, ?, 'battle', ?, ?, ?, 0, ?, ?)`,
      ).run(
        conversationId,
        ownerId,
        buildConversationTitle(prompt || 'Battle Round'),
        modelA.id,
        modelB.id,
        now,
        now,
      );
    }

    const priorA = db
      .prepare(
        `SELECT role, content FROM messages
         WHERE conversation_id = ? AND slot = 'modelA'
         ORDER BY created_at ASC`,
      )
      .all(conversationId) as Array<{ role: 'user' | 'assistant'; content: string }>;

    const priorB = db
      .prepare(
        `SELECT role, content FROM messages
         WHERE conversation_id = ? AND slot = 'modelB'
         ORDER BY created_at ASC`,
      )
      .all(conversationId) as Array<{ role: 'user' | 'assistant'; content: string }>;

    const attMeta = persistAttachmentsMeta(attachments);
    const attJson = attMeta.length > 0 ? JSON.stringify(attMeta) : null;
    const userText =
      prompt || `Attached: ${attachments.map((a) => a.name).join(', ')}`;

    db.prepare(
      `INSERT INTO messages (id, conversation_id, role, slot, content, attachments_json, created_at)
       VALUES (?, ?, 'user', 'modelA', ?, ?, ?)`,
    ).run(crypto.randomUUID(), conversationId, userText, attJson, now);

    db.prepare(
      `INSERT INTO messages (id, conversation_id, role, slot, content, attachments_json, created_at)
       VALUES (?, ?, 'user', 'modelB', ?, ?, ?)`,
    ).run(crypto.randomUUID(), conversationId, userText, attJson, now);

    initSse(res);
    sendSse(res, 'meta', { conversationId, userAttachments: attMeta });

    try {
      const [resA, resB] = await Promise.all([
        streamModelResponse({
          model: modelA,
          prompt,
          history: priorA,
          attachments,
          responseMode: modelA.responseMode,
          systemPrompt: settings.defaultSystemPrompt,
          codeMode,
          searchEnabled,
          onDelta: (text) => sendSse(res, 'delta', { slot: 'modelA', text }),
          onThinking: (summary) =>
            sendSse(res, 'thinking', { slot: 'modelA', summary }),
        }),
        streamModelResponse({
          model: modelB,
          prompt,
          history: priorB,
          attachments,
          responseMode: modelB.responseMode,
          systemPrompt: settings.defaultSystemPrompt,
          codeMode,
          searchEnabled,
          onDelta: (text) => sendSse(res, 'delta', { slot: 'modelB', text }),
          onThinking: (summary) =>
            sendSse(res, 'thinking', { slot: 'modelB', summary }),
        }),
      ]);

      const finishedAt = new Date().toISOString();
      const mediaA = persistGeneratedAudio(resA.generatedAudio);
      const mediaB = persistGeneratedAudio(resB.generatedAudio);

      db.prepare(
        `INSERT INTO messages (id, conversation_id, role, slot, model_id, model_name, content, thinking_summary, citations_json, media_json, created_at)
         VALUES (?, ?, 'assistant', 'modelA', ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        conversationId,
        modelA.id,
        modelA.name,
        resA.text || 'No response generated.',
        resA.thinkingSummary || null,
        resA.citations.length > 0 ? JSON.stringify(resA.citations) : null,
        mediaA.length > 0 ? JSON.stringify(mediaA) : null,
        finishedAt,
      );

      db.prepare(
        `INSERT INTO messages (id, conversation_id, role, slot, model_id, model_name, content, thinking_summary, citations_json, media_json, created_at)
         VALUES (?, ?, 'assistant', 'modelB', ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        conversationId,
        modelB.id,
        modelB.name,
        resB.text || 'No response generated.',
        resB.thinkingSummary || null,
        resB.citations.length > 0 ? JSON.stringify(resB.citations) : null,
        mediaB.length > 0 ? JSON.stringify(mediaB) : null,
        finishedAt,
      );

      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(
        finishedAt,
        conversationId,
      );

      sendSse(res, 'done', {
        conversationId,
        citationsA: resA.citations,
        citationsB: resB.citations,
        mediaA,
        mediaB,
      });
      res.end();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to stream battle models.';
      sendSse(res, 'error', { message });
      res.end();
    }
  });

  // Vote in Battle Arena & reveal model identities
  app.post('/api/battle/:id/vote', (req, res) => {
    const ownerId = resolveOwnerId(req);
    const winner = req.body?.winner;
    if (
      winner !== 'A' &&
      winner !== 'B' &&
      winner !== 'tie' &&
      winner !== 'both_bad'
    ) {
      res.status(400).json({ error: 'Invalid vote selection.' });
      return;
    }

    const conv = db
      .prepare(
        "SELECT * FROM conversations WHERE id = ? AND owner_id = ? AND mode = 'battle'",
      )
      .get(req.params.id, ownerId) as ConversationRow | undefined;

    if (!conv) {
      res.status(404).json({ error: 'Battle session not found.' });
      return;
    }

    const modelA = findModelById(conv.model_id);
    const modelB = findModelById(conv.secondary_model_id ?? undefined);
    let voteWeight = 1.0;
    let flaggedSuspicious = false;
    let auditWarning: string | null = null;

    if (conv.battle_revealed === 0) {
      const nowMs = Date.now();
      const now = new Date(nowMs).toISOString();
      const rawIp =
        (typeof req.headers['x-forwarded-for'] === 'string'
          ? req.headers['x-forwarded-for'].split(',')[0]
          : req.ip) || 'unknown';
      const ipHash = hashIpAddress(rawIp);
      const pairKey = buildCanonicalPairKey(modelA.id, modelB.id);

      // 1) Rate limit per IP (max 30 votes / hour) and per account/session (max 20 / hour)
      const oneHourAgo = new Date(nowMs - 3_600_000).toISOString();
      const ipVotes = (
        db
          .prepare('SELECT COUNT(*) as cnt FROM vote_audit WHERE ip_hash = ? AND created_at >= ?')
          .get(ipHash, oneHourAgo) as { cnt: number }
      ).cnt;
      if (!checkRateLimitCount({ countInWindow: ipVotes, maxAllowed: 30 }).allowed) {
        res.status(429).json({
          error: 'Vote rate limit reached for this network. Please wait before voting again.',
        });
        return;
      }

      const ownerVotes = (
        db
          .prepare('SELECT COUNT(*) as cnt FROM vote_audit WHERE owner_id = ? AND created_at >= ?')
          .get(ownerId, oneHourAgo) as { cnt: number }
      ).cnt;
      if (!checkRateLimitCount({ countInWindow: ownerVotes, maxAllowed: 20 }).allowed) {
        res.status(429).json({
          error: 'Vote rate limit reached for this account. Please try again later.',
        });
        return;
      }

      // 2) One weighted vote per session/account per model pair within 24 hours
      const dayAgo = new Date(nowMs - 24 * 3_600_000).toISOString();
      const existingPairCount = (
        db
          .prepare(
            'SELECT COUNT(*) as cnt FROM vote_audit WHERE owner_id = ? AND pair_key = ? AND created_at >= ?',
          )
          .get(ownerId, pairKey, dayAgo) as { cnt: number }
      ).cnt;

      // 3) Compute voter tier weight (established=1.0, new_account=0.6, guest=0.35)
      const isAuthenticated = ownerId.startsWith('user:');
      let accountCreatedAt: string | null = null;
      if (isAuthenticated) {
        const userRow = db
          .prepare('SELECT created_at FROM users WHERE id = ?')
          .get(ownerId.slice(5)) as { created_at: string } | undefined;
        accountCreatedAt = userRow?.created_at ?? null;
      }
      const tierInfo = determineVoterWeight({
        isAuthenticated,
        accountCreatedAt,
        nowMs,
      });
      voteWeight = tierInfo.weight;

      // 4) Detect suspicious repetitive voting patterns
      const recentRows = db
        .prepare(
          `SELECT winner, model_a_id, model_b_id
           FROM battle_votes
           WHERE owner_id = ?
           ORDER BY created_at DESC
           LIMIT 11`,
        )
        .all(ownerId) as Array<{
        winner: 'A' | 'B' | 'tie' | 'both_bad';
        model_a_id: string;
        model_b_id: string;
      }>;

      const recentWinners = [winner, ...recentRows.map((r) => r.winner)];
      const recentWinnerModelIds = [
        winner === 'A' ? modelA.id : winner === 'B' ? modelB.id : '',
        ...recentRows.map((r) =>
          r.winner === 'A' ? r.model_a_id : r.winner === 'B' ? r.model_b_id : '',
        ),
      ].filter(Boolean);

      const suspicion = detectSuspiciousVotePattern({
        recentWinners,
        recentWinnerModelIds,
      });

      if (existingPairCount > 0) {
        voteWeight = Math.min(voteWeight, 0.1);
        flaggedSuspicious = true;
        auditWarning = 'Duplicate model pair voted within 24h cooldown (downweighted).';
      } else if (suspicion.isSuspicious) {
        voteWeight = 0.15;
        flaggedSuspicious = true;
        auditWarning = suspicion.reason;
      }

      const voteId = crypto.randomUUID();

      db.prepare(
        'UPDATE conversations SET battle_vote = ?, battle_revealed = 1, updated_at = ? WHERE id = ?',
      ).run(winner, now, conv.id);

      db.prepare(
        `INSERT INTO battle_votes (id, conversation_id, owner_id, model_a_id, model_b_id, winner, weight, category, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        voteId,
        conv.id,
        ownerId,
        modelA.id,
        modelB.id,
        winner,
        voteWeight,
        'overall',
        now,
      );

      db.prepare(
        `INSERT INTO vote_audit
          (id, vote_id, owner_id, ip_hash, pair_key, winner, weight, voter_tier, is_suspicious, suspicious_reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        voteId,
        ownerId,
        ipHash,
        pairKey,
        winner,
        voteWeight,
        tierInfo.voterTier,
        flaggedSuspicious ? 1 : 0,
        auditWarning,
        now,
      );
    }

    res.json({
      winner: conv.battle_vote ?? winner,
      modelA,
      modelB,
      leaderboard: getBattleLeaderboard().slice(0, 10),
      audit: {
        weight: voteWeight,
        flagged: flaggedSuspicious,
        warning: auditWarning,
      },
    });
  });

  app.get('/api/battle/leaderboard', (_req, res) => {
    res.json({ leaderboard: getBattleLeaderboard() });
  });

  // Compare Models SSE stream (two chosen models side-by-side)
  app.post('/api/compare/stream', async (req: Request, res: Response) => {
    const ownerId = resolveOwnerId(req);
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const attachments = sanitizeAttachments(req.body?.attachments);

    if (!prompt && attachments.length === 0) {
      res.status(400).json({ error: 'Prompt or attachment is required.' });
      return;
    }

    const settings = getOwnerSettings(ownerId);
    const modelA = findModelById(
      typeof req.body?.modelAId === 'string'
        ? req.body.modelAId
        : settings.defaultModelId,
    );
    const modelB = findModelById(
      typeof req.body?.modelBId === 'string'
        ? req.body.modelBId
        : 'openai/gpt-4o',
    );
    const codeMode = Boolean(req.body?.codeMode);
    const searchEnabled = Boolean(req.body?.searchEnabled);
    const requestedConvId =
      typeof req.body?.conversationId === 'string' ? req.body.conversationId : '';

    let conversationId = requestedConvId;
    const now = new Date().toISOString();

    if (conversationId) {
      const existing = db
        .prepare(
          "SELECT id FROM conversations WHERE id = ? AND owner_id = ? AND mode = 'compare'",
        )
        .get(conversationId, ownerId) as { id: string } | undefined;
      if (!existing) {
        conversationId = '';
      }
    }

    if (!conversationId) {
      conversationId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO conversations (id, owner_id, mode, title, model_id, secondary_model_id, created_at, updated_at)
         VALUES (?, ?, 'compare', ?, ?, ?, ?, ?)`,
      ).run(
        conversationId,
        ownerId,
        buildConversationTitle(prompt || 'Model Comparison'),
        modelA.id,
        modelB.id,
        now,
        now,
      );
    } else {
      db.prepare(
        'UPDATE conversations SET model_id = ?, secondary_model_id = ?, updated_at = ? WHERE id = ?',
      ).run(modelA.id, modelB.id, now, conversationId);
    }

    const priorA = db
      .prepare(
        `SELECT role, content FROM messages
         WHERE conversation_id = ? AND slot = 'modelA'
         ORDER BY created_at ASC`,
      )
      .all(conversationId) as Array<{ role: 'user' | 'assistant'; content: string }>;

    const priorB = db
      .prepare(
        `SELECT role, content FROM messages
         WHERE conversation_id = ? AND slot = 'modelB'
         ORDER BY created_at ASC`,
      )
      .all(conversationId) as Array<{ role: 'user' | 'assistant'; content: string }>;

    const attMeta = persistAttachmentsMeta(attachments);
    const attJson = attMeta.length > 0 ? JSON.stringify(attMeta) : null;
    const userText =
      prompt || `Attached: ${attachments.map((a) => a.name).join(', ')}`;

    db.prepare(
      `INSERT INTO messages (id, conversation_id, role, slot, content, attachments_json, created_at)
       VALUES (?, ?, 'user', 'modelA', ?, ?, ?)`,
    ).run(crypto.randomUUID(), conversationId, userText, attJson, now);

    db.prepare(
      `INSERT INTO messages (id, conversation_id, role, slot, content, attachments_json, created_at)
       VALUES (?, ?, 'user', 'modelB', ?, ?, ?)`,
    ).run(crypto.randomUUID(), conversationId, userText, attJson, now);

    initSse(res);
    sendSse(res, 'meta', {
      conversationId,
      userAttachments: attMeta,
      modelAName: modelA.name,
      modelBName: modelB.name,
    });

    try {
      const [resA, resB] = await Promise.all([
        streamModelResponse({
          model: modelA,
          prompt,
          history: priorA,
          attachments,
          responseMode: modelA.responseMode || settings.defaultResponseMode,
          systemPrompt: settings.defaultSystemPrompt,
          codeMode,
          searchEnabled,
          onDelta: (text) => sendSse(res, 'delta', { slot: 'modelA', text }),
          onThinking: (summary) =>
            sendSse(res, 'thinking', { slot: 'modelA', summary }),
        }),
        streamModelResponse({
          model: modelB,
          prompt,
          history: priorB,
          attachments,
          responseMode: modelB.responseMode || settings.defaultResponseMode,
          systemPrompt: settings.defaultSystemPrompt,
          codeMode,
          searchEnabled,
          onDelta: (text) => sendSse(res, 'delta', { slot: 'modelB', text }),
          onThinking: (summary) =>
            sendSse(res, 'thinking', { slot: 'modelB', summary }),
        }),
      ]);

      const finishedAt = new Date().toISOString();
      const mediaA = persistGeneratedAudio(resA.generatedAudio);
      const mediaB = persistGeneratedAudio(resB.generatedAudio);

      db.prepare(
        `INSERT INTO messages (id, conversation_id, role, slot, model_id, model_name, content, thinking_summary, citations_json, media_json, created_at)
         VALUES (?, ?, 'assistant', 'modelA', ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        conversationId,
        modelA.id,
        modelA.name,
        resA.text || 'No response generated.',
        resA.thinkingSummary || null,
        resA.citations.length > 0 ? JSON.stringify(resA.citations) : null,
        mediaA.length > 0 ? JSON.stringify(mediaA) : null,
        finishedAt,
      );

      db.prepare(
        `INSERT INTO messages (id, conversation_id, role, slot, model_id, model_name, content, thinking_summary, citations_json, media_json, created_at)
         VALUES (?, ?, 'assistant', 'modelB', ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        conversationId,
        modelB.id,
        modelB.name,
        resB.text || 'No response generated.',
        resB.thinkingSummary || null,
        resB.citations.length > 0 ? JSON.stringify(resB.citations) : null,
        mediaB.length > 0 ? JSON.stringify(mediaB) : null,
        finishedAt,
      );

      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(
        finishedAt,
        conversationId,
      );

      sendSse(res, 'done', {
        conversationId,
        citationsA: resA.citations,
        citationsB: resB.citations,
        mediaA,
        mediaB,
      });
      res.end();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to stream compared models.';
      sendSse(res, 'error', { message });
      res.end();
    }
  });

  registerLeaderboardAndAdminRoutes(app);
}
