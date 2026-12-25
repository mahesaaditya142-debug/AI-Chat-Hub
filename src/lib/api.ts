import type {
  AIModelInfo,
  AuthUser,
  BattleStatsEntry,
  ChatAttachment,
  ChatMessageRecord,
  ConversationRecord,
  MessageMediaItem,
  ModelCapability,
  ResponseMode,
  SourceCitation,
  UserSettings,
} from '../../shared/types.ts';

let memoryAuthToken: string | null = null;

const CLIENT_ID_STORAGE_KEY = 'ai_chat_hub_client_id';

export function getClientId(): string {
  if (typeof window === 'undefined') return 'client_ssr_default';
  let id = window.localStorage.getItem(CLIENT_ID_STORAGE_KEY);
  if (!id || !/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
    id = `client_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, id);
  }
  return id;
}

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

function buildHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Client-Id': getClientId(),
    ...extra,
  };
  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }
  return headers;
}

async function requestJson<T>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: buildHeaders({
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof (data as { error?: string }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed with status ${res.status}`;
    throw new Error(message);
  }
  return data as T;
}

export interface ModelsResponse {
  models: AIModelInfo[];
  stats: {
    totalModels: number;
    activeModels: number;
    providerCount: number;
    providers: string[];
  };
}

export async function fetchModels(params?: {
  query?: string;
  provider?: string;
  capability?: ModelCapability | 'all';
  mode?: ResponseMode | 'all';
  status?: 'Active' | 'Inactive' | 'all';
}): Promise<ModelsResponse> {
  const qs = new URLSearchParams();
  if (params?.query) qs.set('query', params.query);
  if (params?.provider && params.provider !== 'all') qs.set('provider', params.provider);
  if (params?.capability && params.capability !== 'all') {
    qs.set('capability', params.capability);
  }
  if (params?.mode && params.mode !== 'all') qs.set('mode', params.mode);
  if (params?.status && params.status !== 'all') qs.set('status', params.status);
  const queryString = qs.toString();
  return requestJson<ModelsResponse>(
    `/api/models${queryString ? `?${queryString}` : ''}`,
  );
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  if (!memoryAuthToken) return null;
  const data = await requestJson<{ user: AuthUser | null }>('/api/auth/me');
  return data.user;
}

export async function loginUser(
  email: string,
  password: string,
): Promise<{ token: string; user: AuthUser }> {
  const data = await requestJson<{ token: string; user: AuthUser }>(
    '/api/auth/login',
    {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    },
  );
  setAuthToken(data.token);
  return data;
}

export async function registerUser(
  email: string,
  password: string,
  displayName?: string,
): Promise<{ token: string; user: AuthUser }> {
  const data = await requestJson<{ token: string; user: AuthUser }>(
    '/api/auth/register',
    {
      method: 'POST',
      body: JSON.stringify({ email, password, displayName }),
    },
  );
  setAuthToken(data.token);
  return data;
}

export async function requestPasswordReset(
  email: string,
): Promise<{ ok: boolean; message: string }> {
  return requestJson<{ ok: boolean; message: string }>(
    '/api/auth/forgot-password',
    {
      method: 'POST',
      body: JSON.stringify({ email }),
    },
  );
}

export async function fetchSettings(): Promise<UserSettings> {
  const data = await requestJson<{ settings: UserSettings }>('/api/settings');
  return data.settings;
}

export async function saveSettings(
  settings: UserSettings,
): Promise<UserSettings> {
  const data = await requestJson<{ settings: UserSettings }>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
  return data.settings;
}

export async function fetchHistory(): Promise<ConversationRecord[]> {
  const data = await requestJson<{ conversations: ConversationRecord[] }>(
    '/api/history',
  );
  return data.conversations;
}

export async function fetchConversation(id: string): Promise<{
  conversation: ConversationRecord;
  messages: ChatMessageRecord[];
}> {
  return requestJson<{
    conversation: ConversationRecord;
    messages: ChatMessageRecord[];
  }>(`/api/history/${encodeURIComponent(id)}`);
}

export async function deleteConversation(id: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/history/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function clearAllHistory(): Promise<void> {
  await requestJson<{ ok: boolean }>('/api/history', { method: 'DELETE' });
}

export async function voteBattle(
  conversationId: string,
  winner: 'A' | 'B' | 'tie' | 'both_bad',
): Promise<{
  winner: string;
  modelA: AIModelInfo;
  modelB: AIModelInfo;
  leaderboard: BattleStatsEntry[];
}> {
  return requestJson(`/api/battle/${encodeURIComponent(conversationId)}/vote`, {
    method: 'POST',
    body: JSON.stringify({ winner }),
  });
}

export async function fetchLeaderboard(): Promise<BattleStatsEntry[]> {
  const data = await requestJson<{ leaderboard: BattleStatsEntry[] }>(
    '/api/battle/leaderboard',
  );
  return data.leaderboard;
}

export async function generateTtsAudio(
  text: string,
  messageId?: string,
): Promise<MessageMediaItem> {
  const data = await requestJson<{ media: MessageMediaItem }>('/api/media/tts', {
    method: 'POST',
    body: JSON.stringify({ text, messageId }),
  });
  return data.media;
}

export interface StreamCallbacks {
  onMeta?: (meta: {
    conversationId: string;
    userMessageId?: string;
    userAttachments?: MessageMediaItem[];
    modelId?: string;
    modelName?: string;
    modelAName?: string;
    modelBName?: string;
  }) => void;
  onDelta: (slot: 'main' | 'modelA' | 'modelB', text: string) => void;
  onThinking?: (slot: 'main' | 'modelA' | 'modelB', summary: string) => void;
  onDone?: (payload: {
    conversationId: string;
    messageId?: string;
    citations?: SourceCitation[];
    citationsA?: SourceCitation[];
    citationsB?: SourceCitation[];
    thinkingSummary?: string;
    media?: MessageMediaItem[];
    mediaA?: MessageMediaItem[];
    mediaB?: MessageMediaItem[];
    searchUsed?: boolean;
  }) => void;
  onError: (message: string) => void;
}

export async function streamChatEndpoint(
  endpoint: '/api/chat/stream' | '/api/battle/stream' | '/api/compare/stream',
  body: {
    conversationId?: string;
    modelId?: string;
    modelAId?: string;
    modelBId?: string;
    prompt: string;
    attachments?: ChatAttachment[];
    responseMode?: ResponseMode;
    codeMode?: boolean;
    searchEnabled?: boolean;
  },
  callbacks: StreamCallbacks,
): Promise<void> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    const msg =
      typeof (errData as { error?: string }).error === 'string'
        ? (errData as { error: string }).error
        : `Request failed with status ${res.status}`;
    callbacks.onError(msg);
    return;
  }

  if (!res.body) {
    callbacks.onError('Streaming response body unavailable.');
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (rawBlock: string) => {
    const lines = rawBlock.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const rawJson = dataLines.join('\n');
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawJson) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'meta') {
      callbacks.onMeta?.(
        parsed as {
          conversationId: string;
          userMessageId?: string;
          userAttachments?: MessageMediaItem[];
          modelId?: string;
          modelName?: string;
          modelAName?: string;
          modelBName?: string;
        },
      );
    } else if (eventName === 'delta') {
      const slot =
        parsed.slot === 'modelA' || parsed.slot === 'modelB'
          ? parsed.slot
          : 'main';
      if (typeof parsed.text === 'string') {
        callbacks.onDelta(slot, parsed.text);
      }
    } else if (eventName === 'thinking') {
      const slot =
        parsed.slot === 'modelA' || parsed.slot === 'modelB'
          ? parsed.slot
          : 'main';
      if (typeof parsed.summary === 'string') {
        callbacks.onThinking?.(slot, parsed.summary);
      }
    } else if (eventName === 'done') {
      callbacks.onDone?.(
        parsed as {
          conversationId: string;
          messageId?: string;
          citations?: SourceCitation[];
          citationsA?: SourceCitation[];
          citationsB?: SourceCitation[];
          thinkingSummary?: string;
          media?: MessageMediaItem[];
          mediaA?: MessageMediaItem[];
          mediaB?: MessageMediaItem[];
          searchUsed?: boolean;
        },
      );
    } else if (eventName === 'error') {
      callbacks.onError(
        typeof parsed.message === 'string'
          ? parsed.message
          : 'Streaming error occurred.',
      );
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let separatorIndex = buffer.indexOf('\n\n');
    while (separatorIndex !== -1) {
      const block = buffer.slice(0, separatorIndex);
      buffer = buffer.slice(separatorIndex + 2);
      if (block.trim()) {
        processBlock(block);
      }
      separatorIndex = buffer.indexOf('\n\n');
    }
  }

  if (buffer.trim()) {
    processBlock(buffer);
  }
}
