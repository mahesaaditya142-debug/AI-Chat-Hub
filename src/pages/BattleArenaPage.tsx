import { Plus, Swords, Trophy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AIModelInfo,
  BattleStatsEntry,
  ChatAttachment,
  ChatMessageRecord,
} from '../../shared/types.ts';
import { ChatComposer } from '../components/ChatComposer.tsx';
import { MessageView } from '../components/MessageView.tsx';
import {
  fetchConversation,
  fetchLeaderboard,
  streamChatEndpoint,
  voteBattle,
} from '../lib/api.ts';

interface BattleArenaPageProps {
  initialConversationId?: string;
}

export function BattleArenaPage({
  initialConversationId,
}: BattleArenaPageProps) {
  const [conversationId, setConversationId] = useState<string | undefined>(
    initialConversationId,
  );
  const [messagesA, setMessagesA] = useState<ChatMessageRecord[]>([]);
  const [messagesB, setMessagesB] = useState<ChatMessageRecord[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [revealedModels, setRevealedModels] = useState<{
    winner: string;
    modelA: AIModelInfo;
    modelB: AIModelInfo;
  } | null>(null);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [leaderboard, setLeaderboard] = useState<BattleStatsEntry[]>([]);
  const endARef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!initialConversationId) return;
    let cancelled = false;
    fetchConversation(initialConversationId)
      .then((data) => {
        if (cancelled) return;
        setConversationId(data.conversation.id);
        setMessagesA(data.messages.filter((m) => m.slot === 'modelA'));
        setMessagesB(data.messages.filter((m) => m.slot === 'modelB'));
        if (data.conversation.battleRevealed && data.conversation.battleVote) {
          const msgA = data.messages.find(
            (m) => m.slot === 'modelA' && m.role === 'assistant',
          );
          const msgB = data.messages.find(
            (m) => m.slot === 'modelB' && m.role === 'assistant',
          );
          setRevealedModels({
            winner: data.conversation.battleVote,
            modelA: {
              id: data.conversation.modelId,
              name: msgA?.modelName ?? data.conversation.modelId,
              provider: data.conversation.modelId.split('/')[0] ?? 'ai',
              description: '',
              contextK: 0,
              inputPricePerM: 0,
              outputPricePerM: 0,
              status: 'Active',
              capabilities: [],
              responseMode: 'Fast',
              runtimeModel: 'gemini-4-hydrogen',
              personaStyle: '',
            },
            modelB: {
              id: data.conversation.secondaryModelId ?? '',
              name:
                msgB?.modelName ?? data.conversation.secondaryModelId ?? 'Model B',
              provider:
                (data.conversation.secondaryModelId ?? '').split('/')[0] ?? 'ai',
              description: '',
              contextK: 0,
              inputPricePerM: 0,
              outputPricePerM: 0,
              status: 'Active',
              capabilities: [],
              responseMode: 'Fast',
              runtimeModel: 'gemini-4-hydrogen',
              personaStyle: '',
            },
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Failed to load battle.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialConversationId]);

  const handleToggleLeaderboard = async () => {
    const next = !showLeaderboard;
    setShowLeaderboard(next);
    if (next) {
      try {
        const list = await fetchLeaderboard();
        setLeaderboard(list);
      } catch {
        // Ignore leaderboard read error
      }
    }
  };

  const handleNewBattle = () => {
    setConversationId(undefined);
    setMessagesA([]);
    setMessagesB([]);
    setRevealedModels(null);
    setErrorMsg(null);
  };

  const handleSend = async (payload: {
    prompt: string;
    attachments: ChatAttachment[];
    codeMode: boolean;
    searchEnabled: boolean;
  }) => {
    setErrorMsg(null);
    const nowIso = new Date().toISOString();
    const userAId = `temp-ua-${Date.now()}`;
    const userBId = `temp-ub-${Date.now()}`;
    const aiAId = `temp-aa-${Date.now()}`;
    const aiBId = `temp-ab-${Date.now()}`;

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
        content: '',
        createdAt: nowIso,
      },
    ]);

    setIsStreaming(true);

    await streamChatEndpoint(
      '/api/battle/stream',
      {
        conversationId,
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
    endARef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleVote = async (winner: 'A' | 'B' | 'tie' | 'both_bad') => {
    if (!conversationId || isStreaming) return;
    try {
      const result = await voteBattle(conversationId, winner);
      setRevealedModels({
        winner: result.winner,
        modelA: result.modelA,
        modelB: result.modelB,
      });
      setLeaderboard(result.leaderboard);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to record battle vote.',
      );
    }
  };

  const canVote =
    Boolean(conversationId) &&
    messagesA.some((m) => m.role === 'assistant' && m.content) &&
    !isStreaming &&
    !revealedModels;

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)] md:h-screen bg-white">
      {/* Header */}
      <div className="min-h-14 px-4 sm:px-6 py-2 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <Swords className="w-5 h-5 text-violet-600 shrink-0" aria-hidden="true" />
          <h1 className="text-base font-semibold text-slate-900">
            Battle Arena
          </h1>
          {messagesA.length > 0 && (
            <button
              type="button"
              onClick={handleNewBattle}
              disabled={isStreaming}
              className="ml-1 inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Battle</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(canVote || revealedModels) && (
            <>
              <button
                type="button"
                disabled={!canVote}
                onClick={() => void handleVote('A')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  revealedModels?.winner === 'A'
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 disabled:opacity-60'
                }`}
              >
                Model A Lebih Baik
              </button>
              <button
                type="button"
                disabled={!canVote}
                onClick={() => void handleVote('B')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  revealedModels?.winner === 'B'
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 disabled:opacity-60'
                }`}
              >
                Model B Lebih Baik
              </button>
              {canVote && (
                <button
                  type="button"
                  onClick={() => void handleVote('tie')}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border bg-white text-slate-700 border-slate-200 hover:bg-slate-50 whitespace-nowrap"
                >
                  Tie
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => void handleToggleLeaderboard()}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              showLeaderboard
                ? 'bg-violet-50 text-violet-700 border-violet-200'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Leaderboard</span>
          </button>
        </div>
      </div>

      {/* Optional Leaderboard Drawer */}
      {showLeaderboard && (
        <div className="px-4 sm:px-6 py-4 bg-slate-50 border-b border-slate-200 shrink-0">
          <div className="max-w-4xl mx-auto">
            <h2 className="text-sm font-semibold text-slate-900 mb-2">
              Arena Vote Standings
            </h2>
            {leaderboard.length === 0 ? (
              <p className="text-xs text-slate-500">
                No battle votes recorded yet. Send a prompt and vote to populate standings.
              </p>
            ) : (
              <div className="overflow-x-auto bg-white border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">Model</th>
                      <th className="px-3 py-2 font-medium">Provider</th>
                      <th className="px-3 py-2 font-medium text-right">Wins</th>
                      <th className="px-3 py-2 font-medium text-right">Losses</th>
                      <th className="px-3 py-2 font-medium text-right">Win Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {leaderboard.slice(0, 6).map((entry) => (
                      <tr key={entry.modelId}>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {entry.modelName}
                        </td>
                        <td className="px-3 py-2 text-slate-500">
                          {entry.provider}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-900">
                          {entry.wins}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-500">
                          {entry.losses}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-violet-700">
                          {entry.winRate}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dual Anonymous Column Headers */}
      <div className="grid grid-cols-1 md:grid-cols-2 border-b border-slate-200 bg-slate-50/50 shrink-0">
        <div className="px-5 py-2.5 border-b md:border-b-0 md:border-r border-slate-200 flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wider uppercase text-slate-600">
            {revealedModels ? revealedModels.modelA.name : 'Model A'}
          </span>
          {revealedModels && (
            <span className="text-xs text-slate-500">
              {revealedModels.modelA.provider}
              {revealedModels.winner === 'A' ? ' · Winner' : ''}
            </span>
          )}
        </div>
        <div className="px-5 py-2.5 flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wider uppercase text-slate-600">
            {revealedModels ? revealedModels.modelB.name : 'Model B'}
          </span>
          {revealedModels && (
            <span className="text-xs text-slate-500">
              {revealedModels.modelB.provider}
              {revealedModels.winner === 'B' ? ' · Winner' : ''}
            </span>
          )}
        </div>
      </div>

      {/* Dual Streams */}
      <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
        <div className="overflow-y-auto">
          {messagesA.length > 0 && (
            <MessageView messages={messagesA} isStreaming={isStreaming} />
          )}
          <div ref={endARef} />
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
          placeholder="Mulai pertarungan..."
          isStreaming={isStreaming}
          onSend={handleSend}
        />
      </div>
    </div>
  );
}
