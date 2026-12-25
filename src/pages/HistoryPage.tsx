import { History as HistoryIcon, MessageSquare, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ConversationMode, ConversationRecord } from '../../shared/types.ts';
import type { AppRoute } from '../components/Sidebar.tsx';
import {
  clearAllHistory,
  deleteConversation,
  fetchHistory,
} from '../lib/api.ts';

interface HistoryPageProps {
  onOpenConversation: (mode: ConversationMode, id: string) => void;
  onNavigate: (route: AppRoute) => void;
}

function formatModeLabel(mode: ConversationMode): string {
  if (mode === 'battle') return 'Battle Arena';
  if (mode === 'compare') return 'Compare Models';
  return 'Direct Chat';
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function HistoryPage({
  onOpenConversation,
  onNavigate,
}: HistoryPageProps) {
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadHistory = async () => {
    setLoading(true);
    try {
      const list = await fetchHistory();
      setConversations(list);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to load chat history.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const handleDeleteOne = async (id: string) => {
    try {
      await deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to delete conversation.',
      );
    }
  };

  const handleClearAll = async () => {
    try {
      await clearAllHistory();
      setConversations([]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to clear history.',
      );
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-violet-50 text-violet-600 mt-0.5">
            <HistoryIcon className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900">
              Riwayat Chat
            </h1>
            <p className="text-sm text-slate-500 tabular-nums">
              {conversations.length} percakapan tersimpan di workspace ini.
            </p>
          </div>
        </div>

        {conversations.length > 0 && (
          <button
            type="button"
            onClick={() => void handleClearAll()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear All</span>
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="p-12 bg-white border border-slate-200 rounded-2xl text-center text-sm text-slate-500">
          Loading saved conversations...
        </div>
      ) : conversations.length === 0 ? (
        <div className="p-12 bg-white border border-slate-200 rounded-2xl text-center space-y-3 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <MessageSquare className="w-6 h-6" aria-hidden="true" />
          </div>
          <p className="text-base font-medium text-slate-700">
            Belum ada riwayat percakapan.
          </p>
          <p className="text-xs text-slate-500">
            Riwayat disimpan otomatis saat kamu mengirim pesan.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/chat')}
              className="px-5 py-2 text-xs font-semibold text-white bg-violet-600 rounded-lg hover:bg-violet-700 transition-colors"
            >
              Start Chatting
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 shadow-xs overflow-hidden">
          {conversations.map((conv) => (
            <div
              key={conv.id}
              className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
            >
              <button
                type="button"
                onClick={() => onOpenConversation(conv.mode, conv.id)}
                className="flex-1 min-w-0 text-left space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-md"
              >
                <div className="text-sm font-semibold text-slate-900 truncate">
                  {conv.title}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                  <span className="font-medium text-violet-700">
                    {formatModeLabel(conv.mode)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {conv.messageCount ?? 0}{' '}
                    {(conv.messageCount ?? 0) === 1 ? 'message' : 'messages'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatDate(conv.updatedAt)}</span>
                </div>
              </button>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenConversation(conv.mode, conv.id)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
                >
                  Open
                </button>
                <button
                  type="button"
                  aria-label={`Delete '${conv.title}'`}
                  onClick={() => void handleDeleteOne(conv.id)}
                  className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
