import { Columns2, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AIModelInfo,
  ChatAttachment,
  ChatMessageRecord,
} from '../../shared/types.ts';
import { ChatComposer } from '../components/ChatComposer.tsx';
import { MessageView } from '../components/MessageView.tsx';
import { ModelCombobox } from '../components/ModelCombobox.tsx';
import { fetchConversation, streamChatEndpoint } from '../lib/api.ts';

interface CompareModelsPageProps {
  models: AIModelInfo[];
  defaultModelAId: string;
  defaultModelBId: string;
  initialConversationId?: string;
}

export function CompareModelsPage({
  models,
  defaultModelAId,
  defaultModelBId,
  initialConversationId,
}: CompareModelsPageProps) {
  const [modelAId, setModelAId] = useState(defaultModelAId);
  const [modelBId, setModelBId] = useState(defaultModelBId);
  const [conversationId, setConversationId] = useState<string | undefined>(
    initialConversationId,
  );
  const [messagesA, setMessagesA] = useState<ChatMessageRecord[]>([]);
  const [messagesB, setMessagesB] = useState<ChatMessageRecord[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!initialConversationId) return;
    let cancelled = false;
    fetchConversation(initialConversationId)
      .then((data) => {
        if (cancelled) return;
        setConversationId(data.conversation.id);
        setModelAId(data.conversation.modelId);
        if (data.conversation.secondaryModelId) {
          setModelBId(data.conversation.secondaryModelId);
        }
        setMessagesA(data.messages.filter((m) => m.slot === 'modelA'));
        setMessagesB(data.messages.filter((m) => m.slot === 'modelB'));
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Failed to load comparison.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialConversationId]);

  const handleNewCompare = () => {
    setConversationId(undefined);
    setMessagesA([]);
    setMessagesB([]);
    setErrorMsg(null);
  };

  const handleSend = async (payload: {
    prompt: string;
    attachments: ChatAttachment[];
    codeMode: boolean;
    searchEnabled: boolean;
  }) => {
    setErrorMsg(null);
    const modelA = models.find((m) => m.id === modelAId) ?? models[0];
    const modelB = models.find((m) => m.id === modelBId) ?? models[1] ?? models[0];
    const nowIso = new Date().toISOString();

    const userAId = `cmp-ua-${Date.now()}`;
    const userBId = `cmp-ub-${Date.now()}`;
    const aiAId = `cmp-a-${Date.now()}`;
    const aiBId = `cmp-b-${Date.now()}`;
    const content =
      payload.prompt ||
      `Attached: ${payload.attachments.map((a) => a.name).join(', ')}`;
    const attMeta = payload.attachments.map((a) => ({
      name: a.name,
      mimeType: a.mimeType,
      kind: a.kind,
      url:
        a.kind === 'image' || a.kind === 'audio' || a.kind === 'video'
          ? `data:${a.mimeType};base64,${a.dataBase64}`
          : undefined,
    }));

    setMessagesA((prev) => [
      ...prev,
      {
        id: userAId,
        conversationId: conversationId ?? '',
        role: 'user',
        slot: 'modelA',
        content,
        attachments: attMeta,
        createdAt: nowIso,
      },
      {
        id: aiAId,
        conversationId: conversationId ?? '',
        role: 'assistant',
        slot: 'modelA',
        modelId: modelA?.id,
        modelName: modelA?.name,
        content: '',
        createdAt: nowIso,
      },
    ]);

    setMessagesB((prev) => [
      ...prev,
      {
        id: userBId,
        conversationId: conversationId ?? '',
        role: 'user',
        slot: 'modelB',
        content,
        attachments: attMeta,
        createdAt: nowIso,
      },
      {
        id: aiBId,
        conversationId: conversationId ?? '',
        role: 'assistant',
        slot: 'modelB',
        modelId: modelB?.id,
        modelName: modelB?.name,
        content: '',
        createdAt: nowIso,
      },
    ]);

    setIsStreaming(true);

    await streamChatEndpoint(
      '/api/compare/stream',
      {
        conversationId,
        modelAId,
        modelBId,
        prompt: payload.prompt,
        attachments: payload.attachments,
        codeMode: payload.codeMode,
        searchEnabled: payload.searchEnabled,
      },
      {
        onMeta: (meta) => {
          setConversationId(meta.conversationId);
          if (meta.userAttachments && meta.userAttachments.length > 0) {
            setMessagesA((prev) =>
              prev.map((m) =>
                m.id === userAId ? { ...m, attachments: meta.userAttachments } : m,
              ),
            );
            setMessagesB((prev) =>
              prev.map((m) =>
                m.id === userBId ? { ...m, attachments: meta.userAttachments } : m,
              ),
            );
          }
        },
        onDelta: (slot, text) => {
          if (slot === 'modelA') {
            setMessagesA((prev) =>
              prev.map((m) =>
                m.id === aiAId ? { ...m, content: m.content + text } : m,
              ),
            );
          } else if (slot === 'modelB') {
            setMessagesB((prev) =>
              prev.map((m) =>
                m.id === aiBId ? { ...m, content: m.content + text } : m,
              ),
            );
          }
        },
        onThinking: (slot, summary) => {
          if (slot === 'modelA') {
            setMessagesA((prev) =>
              prev.map((m) =>
                m.id === aiAId ? { ...m, thinkingSummary: summary } : m,
              ),
            );
          } else if (slot === 'modelB') {
            setMessagesB((prev) =>
              prev.map((m) =>
                m.id === aiBId ? { ...m, thinkingSummary: summary } : m,
              ),
            );
          }
        },
        onDone: (done) => {
          setConversationId(done.conversationId);
          setMessagesA((prev) =>
            prev.map((m) =>
              m.id === aiAId
                ? {
                    ...m,
                    citations: done.citationsA,
                    media:
                      done.mediaA && done.mediaA.length > 0 ? done.mediaA : m.media,
                  }
                : m,
            ),
          );
          setMessagesB((prev) =>
            prev.map((m) =>
              m.id === aiBId
                ? {
                    ...m,
                    citations: done.citationsB,
                    media:
                      done.mediaB && done.mediaB.length > 0 ? done.mediaB : m.media,
                  }
                : m,
            ),
          );
        },
        onError: (msg) => {
          setErrorMsg(msg);
          setMessagesA((prev) =>
            prev.filter((m) => !(m.id === aiAId && !m.content)),
          );
          setMessagesB((prev) =>
            prev.filter((m) => !(m.id === aiBId && !m.content)),
          );
        },
      },
    );

    setIsStreaming(false);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)] md:h-screen bg-white">
      <div className="h-14 px-4 sm:px-6 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5">
          <Columns2 className="w-5 h-5 text-violet-600 shrink-0" aria-hidden="true" />
          <h1 className="text-base font-semibold text-slate-900">
            Compare Models
          </h1>
          {messagesA.length > 0 && (
            <button
              type="button"
              onClick={handleNewCompare}
              disabled={isStreaming}
              className="ml-1 inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Compare</span>
            </button>
          )}
        </div>
      </div>

      {/* Model Selectors */}
      <div className="grid grid-cols-1 md:grid-cols-2 border-b border-slate-200 bg-slate-50/40 shrink-0">
        <div className="px-4 py-2.5 border-b md:border-b-0 md:border-r border-slate-200">
          <ModelCombobox
            models={models}
            selectedModelId={modelAId}
            onSelect={setModelAId}
            label="Select left comparison model"
          />
        </div>
        <div className="px-4 py-2.5">
          <ModelCombobox
            models={models}
            selectedModelId={modelBId}
            onSelect={setModelBId}
            label="Select right comparison model"
          />
        </div>
      </div>

      {/* Dual Comparison Panes */}
      <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
        <div className="overflow-y-auto">
          {messagesA.length > 0 && (
            <MessageView messages={messagesA} isStreaming={isStreaming} />
          )}
        </div>
        <div className="overflow-y-auto">
          {messagesB.length > 0 && (
            <MessageView messages={messagesB} isStreaming={isStreaming} />
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-2 bg-red-50 border-t border-red-200 text-xs text-red-700 text-center">
          {errorMsg}
        </div>
      )}

      {/* Composer */}
      <div className="border-t border-slate-200 bg-white shrink-0">
        <ChatComposer
          placeholder="Kirim pesan ke kedua model..."
          isStreaming={isStreaming}
          onSend={handleSend}
        />
      </div>
    </div>
  );
}
