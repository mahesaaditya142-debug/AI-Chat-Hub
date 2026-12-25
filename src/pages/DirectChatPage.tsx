import { Bot, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AIModelInfo,
  ChatAttachment,
  ChatMessageRecord,
  ResponseMode,
} from '../../shared/types.ts';
import { ChatComposer } from '../components/ChatComposer.tsx';
import { MessageView } from '../components/MessageView.tsx';
import { ModelCombobox } from '../components/ModelCombobox.tsx';
import { fetchConversation, streamChatEndpoint } from '../lib/api.ts';

interface DirectChatPageProps {
  models: AIModelInfo[];
  defaultModelId: string;
  defaultResponseMode: ResponseMode;
  initialConversationId?: string;
  initialModelId?: string;
}

export function DirectChatPage({
  models,
  defaultModelId,
  defaultResponseMode,
  initialConversationId,
  initialModelId,
}: DirectChatPageProps) {
  const [selectedModelId, setSelectedModelId] = useState(
    initialModelId || defaultModelId,
  );
  const [activeMode, setActiveMode] = useState<ResponseMode>(() =>
    (initialModelId || defaultModelId).endsWith(':thinking')
      ? 'Thinking'
      : (initialModelId || defaultModelId).endsWith(':reasoning')
        ? 'Reasoning'
        : (initialModelId || defaultModelId).endsWith(':nitro')
          ? 'Fast'
          : defaultResponseMode,
  );
  const [conversationId, setConversationId] = useState<string | undefined>(
    initialConversationId,
  );
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadingConv, setLoadingConv] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialModelId) {
      setSelectedModelId(initialModelId);
    }
  }, [initialModelId]);

  useEffect(() => {
    if (selectedModelId.endsWith(':thinking')) setActiveMode('Thinking');
    else if (selectedModelId.endsWith(':reasoning')) setActiveMode('Reasoning');
    else if (selectedModelId.endsWith(':nitro')) setActiveMode('Fast');
  }, [selectedModelId]);

  useEffect(() => {
    if (!initialConversationId) return;
    let cancelled = false;
    setLoadingConv(true);
    fetchConversation(initialConversationId)
      .then((data) => {
        if (cancelled) return;
        setConversationId(data.conversation.id);
        setSelectedModelId(data.conversation.modelId);
        setMessages(data.messages);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Failed to load conversation.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingConv(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialConversationId]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

  const handleNewChat = () => {
    setConversationId(undefined);
    setMessages([]);
    setErrorMsg(null);
  };

  const handleSend = async (payload: {
    prompt: string;
    attachments: ChatAttachment[];
    codeMode: boolean;
    searchEnabled: boolean;
  }) => {
    setErrorMsg(null);
    const activeModel =
      models.find((m) => m.id === selectedModelId) ?? models[0];

    const userMsgId = `temp-user-${Date.now()}`;
    const assistantMsgId = `temp-ai-${Date.now()}`;
    const nowIso = new Date().toISOString();

    const userMessage: ChatMessageRecord = {
      id: userMsgId,
      conversationId: conversationId ?? '',
      role: 'user',
      slot: 'main',
      content:
        payload.prompt ||
        `Attached: ${payload.attachments.map((a) => a.name).join(', ')}`,
      attachments: payload.attachments.map((a) => ({
        name: a.name,
        mimeType: a.mimeType,
        kind: a.kind,
        url:
          a.kind === 'image' || a.kind === 'audio' || a.kind === 'video'
            ? `data:${a.mimeType};base64,${a.dataBase64}`
            : undefined,
      })),
      createdAt: nowIso,
    };

    const assistantPlaceholder: ChatMessageRecord = {
      id: assistantMsgId,
      conversationId: conversationId ?? '',
      role: 'assistant',
      slot: 'main',
      modelId: activeModel?.id,
      modelName: activeModel?.name,
      content: '',
      createdAt: nowIso,
    };

    setMessages((prev) => [...prev, userMessage, assistantPlaceholder]);
    setIsStreaming(true);

    await streamChatEndpoint(
      '/api/chat/stream',
      {
        conversationId,
        modelId: selectedModelId,
        prompt: payload.prompt,
        attachments: payload.attachments,
        responseMode: activeMode,
        codeMode: payload.codeMode,
        searchEnabled: payload.searchEnabled,
      },
      {
        onMeta: (meta) => {
          setConversationId(meta.conversationId);
          if (meta.userAttachments && meta.userAttachments.length > 0) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === userMsgId
                  ? {
                      ...m,
                      id: meta.userMessageId ?? m.id,
                      attachments: meta.userAttachments,
                    }
                  : m,
              ),
            );
          }
        },
        onDelta: (_slot, text) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, content: m.content + text } : m,
            ),
          );
        },
        onThinking: (_slot, summary) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, thinkingSummary: summary } : m,
            ),
          );
        },
        onDone: (done) => {
          setConversationId(done.conversationId);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    id: done.messageId ?? m.id,
                    citations: done.citations,
                    thinkingSummary: done.thinkingSummary ?? m.thinkingSummary,
                    media: done.media && done.media.length > 0 ? done.media : m.media,
                  }
                : m,
            ),
          );
        },
        onError: (message) => {
          setErrorMsg(message);
          setMessages((prev) =>
            prev.filter((m) => !(m.id === assistantMsgId && !m.content)),
          );
        },
      },
    );

    setIsStreaming(false);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)] md:h-screen bg-white">
      {/* Top Header */}
      <div className="h-14 px-4 sm:px-6 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Bot className="w-5 h-5 text-violet-600 shrink-0" aria-hidden="true" />
          <h1 className="text-base font-semibold text-slate-900 truncate">
            Direct Chat
          </h1>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleNewChat}
              disabled={isStreaming}
              className="ml-2 inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Chat</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            className="hidden sm:inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md"
            role="group"
            aria-label="Response mode"
          >
            {(['Fast', 'Thinking', 'Reasoning'] as ResponseMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setActiveMode(mode)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  activeMode === mode
                    ? 'bg-white text-violet-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <ModelCombobox
            models={models}
            selectedModelId={selectedModelId}
            onSelect={setSelectedModelId}
            label="Select model for Direct Chat"
            align="right"
          />
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto">
        {loadingConv ? (
          <div className="h-full flex items-center justify-center text-sm text-slate-500">
            Loading conversation...
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center px-4 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
              <Bot className="w-6 h-6" aria-hidden="true" />
            </div>
            <p className="text-sm text-slate-500">
              Pilih model dan mulai percakapan ({activeMode} Mode)
            </p>
          </div>
        ) : (
          <MessageView
            messages={messages}
            isStreaming={isStreaming}
            defaultExpandThinking={activeMode === 'Thinking'}
          />
        )}

        {errorMsg && (
          <div className="max-w-3xl mx-auto my-4 px-4">
            <div className="px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl">
              {errorMsg}
            </div>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Bottom Composer */}
      <div className="border-t border-slate-100 bg-white shrink-0">
        <ChatComposer
          placeholder="Ketik pesan..."
          isStreaming={isStreaming}
          onSend={handleSend}
        />
      </div>
    </div>
  );
}
