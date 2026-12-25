import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AIModelInfo,
  LeaderboardCategory,
  ResponseMode,
} from '../../shared/types.ts';
import { ModelCombobox } from '../components/ModelCombobox.tsx';
import {
  addExternalScore,
  fetchAdminModels,
  fetchBenchmarks,
  fetchExternalScores,
  fetchLeaderboard,
  fetchNotifications,
  fetchPersonaPreview,
  fetchSyncLogs,
  type LeaderboardMethod,
  type LeaderboardSort,
  markAllNotificationsRead,
  triggerBenchmarkRun,
  triggerCatalogSync,
  triggerLmarenaSync,
  triggerWeeklySnapshot,
  updateAdminModel,
} from '../lib/leaderboardApi.ts';

interface LeaderboardPageProps {
  models: AIModelInfo[];
}

const CATEGORY_TABS: Array<{ id: LeaderboardCategory; label: string }> = [
  { id: 'overall', label: 'Overall' },
  { id: 'coding', label: 'Coding' },
  { id: 'vision', label: 'Vision' },
  { id: 'reasoning', label: 'Reasoning' },
  { id: 'cost_efficient', label: 'Cost-efficient' },
];

const LINE_COLORS = ['#7c3aed', '#2563eb', '#059669', '#d97706', '#dc2626'];

export function LeaderboardPage({ models }: LeaderboardPageProps) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'rankings' | 'sources' | 'admin'>('rankings');
  const [category, setCategory] = useState<LeaderboardCategory>('overall');
  const [scoringMethod, setScoringMethod] = useState<LeaderboardMethod>('lmarena');
  const [sortBy, setSortBy] = useState<LeaderboardSort>('elo');
  const [includeUnrated, setIncludeUnrated] = useState(false);
  const [rankingSearch, setRankingSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  // Admin & External form states
  const [adminSearch, setAdminSearch] = useState('');
  const [extModelId, setExtModelId] = useState('google/gemini-3-flash-preview');
  const [extSource, setExtSource] = useState('LMArena');
  const [extCategory, setExtCategory] = useState<LeaderboardCategory>('overall');
  const [extScore, setExtScore] = useState('');
  const [extElo, setExtElo] = useState('');
  const [extUrl, setExtUrl] = useState('');
  const [extTosChecked, setExtTosChecked] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Persona inspector state
  const [personaModelId, setPersonaModelId] = useState('anthropic/claude-opus-4.7');
  const [personaMode, setPersonaMode] = useState<ResponseMode>('Thinking');

  const leaderboardQuery = useQuery({
    queryKey: ['leaderboard', category, scoringMethod, sortBy, includeUnrated],
    queryFn: () => fetchLeaderboard(category, scoringMethod, sortBy, includeUnrated),
    refetchInterval: 30_000,
  });

  const externalQuery = useQuery({
    queryKey: ['external-scores'],
    queryFn: fetchExternalScores,
    enabled: activeTab === 'sources',
  });

  const benchmarksQuery = useQuery({
    queryKey: ['benchmarks'],
    queryFn: fetchBenchmarks,
    enabled: activeTab === 'sources' || activeTab === 'admin',
  });

  const adminModelsQuery = useQuery({
    queryKey: ['admin-models', adminSearch],
    queryFn: () => fetchAdminModels(adminSearch),
    enabled: activeTab === 'admin',
  });

  const syncLogsQuery = useQuery({
    queryKey: ['sync-logs'],
    queryFn: fetchSyncLogs,
    enabled: activeTab === 'admin',
  });

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: fetchNotifications,
    refetchInterval: 60_000,
  });

  const personaQuery = useQuery({
    queryKey: ['persona', personaModelId, personaMode],
    queryFn: () => fetchPersonaPreview(personaModelId, personaMode),
    enabled: activeTab === 'admin',
  });

  const syncMutation = useMutation({
    mutationFn: triggerCatalogSync,
    onSuccess: (res) => {
      setFeedbackMsg(res.log.summary);
      void queryClient.invalidateQueries({ queryKey: ['sync-logs'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => setFeedbackMsg(err instanceof Error ? err.message : 'Sync failed.'),
  });

  const snapshotMutation = useMutation({
    mutationFn: triggerWeeklySnapshot,
    onSuccess: (res) => {
      setFeedbackMsg(`Snapshot minggu ${res.weekLabel} disimpan (${res.rowsSaved} baris).`);
      void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
    },
    onError: (err) => setFeedbackMsg(err instanceof Error ? err.message : 'Snapshot failed.'),
  });

  const lmarenaSyncMutation = useMutation({
    mutationFn: triggerLmarenaSync,
    onSuccess: (res) => {
      setFeedbackMsg(
        `LMArena berhasil disinkronkan (${res.publishDate}): ${res.overallCount} overall, ${res.codingCount} coding, ${res.visionCount} vision, ${res.reasoningCount} reasoning.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
      void queryClient.invalidateQueries({ queryKey: ['external-scores'] });
      void queryClient.invalidateQueries({ queryKey: ['sync-logs'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => setFeedbackMsg(err instanceof Error ? err.message : 'Gagal sync LMArena.'),
  });

  const benchmarkMutation = useMutation({
    mutationFn: () => triggerBenchmarkRun(),
    onSuccess: (res) => {
      setFeedbackMsg(res.run.summary ?? 'Benchmark selesai dijalankan.');
      void queryClient.invalidateQueries({ queryKey: ['benchmarks'] });
      void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => setFeedbackMsg(err instanceof Error ? err.message : 'Benchmark failed.'),
  });

  const markReadMutation = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
    },
  });

  const toggleModelMutation = useMutation({
    mutationFn: ({ modelId, isEnabled, fallbackModelId }: { modelId: string; isEnabled?: boolean; fallbackModelId?: string | null }) =>
      updateAdminModel(modelId, { isEnabled, fallbackModelId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-models'] });
    },
  });

  const addExtMutation = useMutation({
    mutationFn: addExternalScore,
    onSuccess: () => {
      setExtScore('');
      setExtElo('');
      setExtUrl('');
      setExtTosChecked(false);
      setFeedbackMsg('Skor eksternal berhasil ditambahkan.');
      void queryClient.invalidateQueries({ queryKey: ['external-scores'] });
      void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
    },
    onError: (err) => setFeedbackMsg(err instanceof Error ? err.message : 'Gagal menyimpan skor.'),
  });

  const data = leaderboardQuery.data;
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;

  const filteredRankings = useMemo(() => {
    const list = data?.rankings ?? [];
    const q = rankingSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((row) =>
      `${row.modelName} ${row.modelId} ${row.provider}`.toLowerCase().includes(q),
    );
  }, [data?.rankings, rankingSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredRankings.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageRankings = useMemo(
    () => filteredRankings.slice(startIdx, startIdx + pageSize),
    [filteredRankings, startIdx, pageSize],
  );

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-violet-50 text-violet-600 mt-0.5">
            <Trophy className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900">
              Leaderboard
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Peringkat Elo resmi dari LMArena (lmarena-ai/leaderboard-dataset), vote Battle Arena, dan benchmark internal.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={lmarenaSyncMutation.isPending}
            onClick={() => lmarenaSyncMutation.mutate()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-60 rounded-lg shadow-xs whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${lmarenaSyncMutation.isPending ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{lmarenaSyncMutation.isPending ? 'Syncing...' : 'Sync LMArena'}</span>
          </button>
          <button
            type="button"
            onClick={() => void leaderboardQuery.refetch()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 shadow-xs whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${leaderboardQuery.isFetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh Data</span>
          </button>
        </div>
      </div>

      {/* Section Tabs */}
      <div
        className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3"
        role="tablist"
        aria-label="Leaderboard sections"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'rankings'}
          onClick={() => setActiveTab('rankings')}
          className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            activeTab === 'rankings'
              ? 'bg-violet-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          1. Peringkat &amp; Tren Elo
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sources'}
          onClick={() => setActiveTab('sources')}
          className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            activeTab === 'sources'
              ? 'bg-violet-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          2. Sumber Data &amp; Anti-Manipulasi
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'admin'}
          onClick={() => setActiveTab('admin')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
            activeTab === 'admin'
              ? 'bg-violet-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <span>3. Admin Sync &amp; Persona</span>
          {unreadCount > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-amber-400 text-slate-900 tabular-nums">
              {unreadCount}
            </span>
          )}
        </button>
      </div>

      {feedbackMsg && (
        <div className="px-4 py-3 text-sm text-violet-800 bg-violet-50 border border-violet-200 rounded-xl flex items-center justify-between gap-3">
          <span>{feedbackMsg}</span>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="text-xs font-semibold text-violet-700 hover:underline"
          >
            Tutup
          </button>
        </div>
      )}

      {/* TAB 1: Rankings & Weekly Elo Trend */}
      {activeTab === 'rankings' && (
        <div className="space-y-6">
          {/* Summary Stats */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-5 bg-white border border-slate-200 rounded-xl shadow-xs">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Total Vote Battle
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {data?.sources.battleVoteCount ?? 0}
              </div>
            </div>
            <div className="p-5 bg-white border border-slate-200 rounded-xl shadow-xs">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Benchmark Internal
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {data?.sources.internalBenchmarkRuns ?? 0} run
              </div>
            </div>
            <div className="p-5 bg-white border border-slate-200 rounded-xl shadow-xs">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Skor Eksternal (Referensi)
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {data?.sources.externalScoreCount ?? 0} entri
              </div>
            </div>
          </div>

          {/* Category Filter & Scoring Method Toggle */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Filter kategori leaderboard"
            >
              {CATEGORY_TABS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setCategory(cat.id);
                    setPage(1);
                  }}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                    category === cat.id
                      ? 'bg-violet-50 border-violet-300 text-violet-700'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div
              className="inline-flex flex-wrap items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg self-start lg:self-auto"
              role="group"
              aria-label="Metode perhitungan skor"
            >
              <button
                type="button"
                aria-pressed={scoringMethod === 'lmarena'}
                onClick={() => {
                  setScoringMethod('lmarena');
                  setPage(1);
                }}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  scoringMethod === 'lmarena'
                    ? 'bg-white text-violet-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                LMArena (Resmi)
              </button>
              <button
                type="button"
                aria-pressed={scoringMethod === 'elo'}
                onClick={() => {
                  setScoringMethod('elo');
                  setPage(1);
                }}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  scoringMethod === 'elo'
                    ? 'bg-white text-violet-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Battle Elo (K=32)
              </button>
              <button
                type="button"
                aria-pressed={scoringMethod === 'bradley_terry'}
                onClick={() => {
                  setScoringMethod('bradley_terry');
                  setPage(1);
                }}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  scoringMethod === 'bradley_terry'
                    ? 'bg-white text-violet-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Bradley-Terry
              </button>
            </div>
          </div>

          {/* Rankings Table */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <h2 className="text-base font-semibold text-slate-900">
                  Tabel Peringkat Elo ({CATEGORY_TABS.find((c) => c.id === category)?.label})
                </h2>
                <p className="text-xs text-slate-500 tabular-nums">
                  {filteredRankings.length.toLocaleString('id-ID')} model ·{' '}
                  {scoringMethod === 'lmarena'
                    ? `Sumber resmi LMArena (${data?.lmarenaMeta?.publishDate || 'terbaru'} · CC-BY-4.0)`
                    : scoringMethod === 'bradley_terry'
                      ? 'Bradley-Terry Battle Arena (Base 1000)'
                      : 'Battle Elo K=32 (Base 1000)'}{' '}
                  · Auto-refresh tiap 30 detik
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative w-full sm:w-72">
                  <Search
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={rankingSearch}
                    onChange={(e) => {
                      setRankingSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Cari nama, ID, atau provider..."
                    aria-label="Cari model di leaderboard"
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-400"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={sortBy}
                    onChange={(e) => {
                      setSortBy(e.target.value as LeaderboardSort);
                      setPage(1);
                    }}
                    aria-label="Urutan leaderboard"
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                  >
                    <option value="elo">
                      Urut: {scoringMethod === 'lmarena' ? 'Elo LMArena' : 'Elo Tertinggi'}
                    </option>
                    <option value="version">Urut: Versi Terbaru</option>
                  </select>
                  {scoringMethod === 'lmarena' && (
                    <button
                      type="button"
                      aria-pressed={includeUnrated}
                      onClick={() => {
                        setIncludeUnrated((v) => !v);
                        setPage(1);
                      }}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        includeUnrated
                          ? 'bg-violet-50 border-violet-300 text-violet-700'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {includeUnrated ? 'Semua Katalog (2.873)' : 'Hanya LMArena'}
                    </button>
                  )}
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setPage(1);
                    }}
                    aria-label="Jumlah baris per halaman"
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                  >
                    <option value={50}>50 / hal</option>
                    <option value={100}>100 / hal</option>
                    <option value={250}>250 / hal</option>
                  </select>
                </div>
              </div>
            </div>

            {leaderboardQuery.isLoading ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Memuat data leaderboard...
              </div>
            ) : !data || filteredRankings.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-700">
                  Tidak ada model yang cocok dengan pencarian atau kategori ini.
                </p>
                <p className="text-xs text-slate-500">
                  Coba ubah kata kunci pencarian atau pilih kategori lain.
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Rank</th>
                        <th className="px-4 py-3">Model</th>
                        <th className="px-4 py-3">Versi</th>
                        <th className="px-4 py-3">Provider</th>
                        <th className="px-4 py-3 text-right">Elo</th>
                        <th className="px-4 py-3 text-right">Jumlah Vote</th>
                        <th className="px-4 py-3 text-right">Confidence Interval</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {pageRankings.map((row) => {
                        const isRated = row.isRated !== false;
                        return (
                          <tr key={`${row.modelId}-${row.rank}`} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3 font-semibold text-slate-900">
                              #{row.rank}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-medium text-slate-900">{row.modelName}</div>
                              <div className="text-xs text-slate-500">{row.modelId.split('::lmarena::')[0]}</div>
                            </td>
                            <td className="px-4 py-3 text-xs font-medium text-slate-600 whitespace-nowrap">
                              {row.versionLabel || '—'}
                            </td>
                            <td className="px-4 py-3">
                              <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide rounded border border-slate-200 text-slate-700">
                                {row.provider}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-violet-700">
                              {isRated ? row.elo.toLocaleString('id-ID') : '—'}
                            </td>
                            <td className="px-4 py-3 text-right text-slate-700">
                              {isRated ? row.votes.toLocaleString('id-ID') : '—'}
                            </td>
                            <td className="px-4 py-3 text-right text-slate-600">
                              {isRated ? `±${row.confidenceInterval}` : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
                  <span>
                    Menampilkan {(startIdx + 1).toLocaleString('id-ID')}–
                    {Math.min(startIdx + pageSize, filteredRankings.length).toLocaleString('id-ID')}{' '}
                    dari {filteredRankings.length.toLocaleString('id-ID')} model
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Prev</span>
                    </button>
                    <span className="px-2 font-medium text-slate-700">
                      Hal {safePage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Weekly Elo Trend Chart (Recharts) */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Grafik Tren Elo per Minggu
                </h2>
                <p className="text-xs text-slate-500">
                  Diambil dari snapshot mingguan yang disimpan otomatis oleh cron job.
                </p>
              </div>
              <button
                type="button"
                onClick={() => snapshotMutation.mutate()}
                disabled={snapshotMutation.isPending}
                className="px-3 py-1.5 text-xs font-medium text-violet-700 bg-violet-50 hover:bg-violet-100 rounded-md"
              >
                {snapshotMutation.isPending ? 'Menyimpan...' : 'Simpan Snapshot'}
              </button>
            </div>

            {data && data.trends.points.length > 0 ? (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.trends.points}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="week" tick={{ fontSize: 12, fill: '#64748b' }} />
                    <YAxis domain={['auto', 'auto']} tick={{ fontSize: 12, fill: '#64748b' }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    {data.trends.seriesKeys.map((key, idx) => (
                      <Line
                        key={key}
                        type="monotone"
                        dataKey={key}
                        stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                        strokeWidth={2}
                        dot={{ r: 4 }}
                        activeDot={{ r: 6 }}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-44 flex items-center justify-center text-sm text-slate-500 bg-slate-50/70 rounded-lg border border-dashed border-slate-200">
                Belum ada snapshot mingguan. Klik &ldquo;Simpan Snapshot&rdquo; setelah terdapat data vote atau benchmark.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Data Sources, Internal Benchmark, External Import & Anti-Manipulation */}
      {activeTab === 'sources' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="p-5 bg-white border border-slate-200 rounded-xl shadow-xs space-y-2">
              <div className="flex items-center gap-2 text-violet-700 font-semibold text-sm">
                <Trophy className="w-4 h-4" />
                <span>1. Vote Mode Battle</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Setiap pilihan anonim di Battle Arena memperbarui rating dari <strong>base 1000</strong> dengan faktor <strong>K=32</strong> (a=1.0, b=0.0, tie=0.5, <strong>both_bad dikecualikan</strong>) dan bobot anti-manipulasi (Established: 1.0, Akun baru &lt;24j: 0.6, Guest: 0.35). Tersedia pula batch <strong>Bradley-Terry</strong> independen urutan vote.
              </p>
            </div>

            <div className="p-5 bg-white border border-slate-200 rounded-xl shadow-xs space-y-3">
              <div className="flex items-center gap-2 text-violet-700 font-semibold text-sm">
                <Play className="w-4 h-4" />
                <span>2. Benchmark Internal</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Menjalankan sampel kecil dataset standar (MMLU, GSM8K, HumanEval) ke model utama setiap minggu untuk skor objektif berkala.
              </p>
              <button
                type="button"
                onClick={() => benchmarkMutation.mutate()}
                disabled={benchmarkMutation.isPending}
                className="w-full px-3 py-2 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-60 rounded-lg"
              >
                {benchmarkMutation.isPending
                  ? 'Menjalankan Benchmark...'
                  : 'Jalankan Benchmark Sampel'}
              </button>
            </div>

            <div className="p-5 bg-white border border-slate-200 rounded-xl shadow-xs space-y-2">
              <div className="flex items-center gap-2 text-violet-700 font-semibold text-sm">
                <Database className="w-4 h-4" />
                <span>3. Skor Resmi LMArena &amp; Eksternal</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Skor Elo utama diambil langsung dari dataset resmi <strong>lmarena-ai/leaderboard-dataset</strong> (lisensi CC-BY-4.0) di Hugging Face untuk kategori Overall, Coding, Vision, dan Reasoning (Hard Prompts). Anda juga dapat mengimpor skor tambahan dari Artificial Analysis atau OpenRouter dengan verifikasi ToS.
              </p>
            </div>
          </div>

          {/* Anti-Manipulation Audit Summary */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Anti-Manipulasi &amp; Perhitungan Skor Elo
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center tabular-nums">
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                <div className="text-lg font-bold text-slate-900">
                  {data?.auditSummary.totalAuditedVotes ?? 0}
                </div>
                <div className="text-[11px] text-slate-500">Vote Diaudit</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                <div className="text-lg font-bold text-emerald-700">
                  {data?.auditSummary.establishedVotes ?? 0}
                </div>
                <div className="text-[11px] text-slate-500">Established (1.0x)</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                <div className="text-lg font-bold text-blue-700">
                  {data?.auditSummary.newAccountVotes ?? 0}
                </div>
                <div className="text-[11px] text-slate-500">Akun Baru (0.6x)</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                <div className="text-lg font-bold text-slate-700">
                  {data?.auditSummary.guestVotes ?? 0}
                </div>
                <div className="text-[11px] text-slate-500">Guest (0.35x)</div>
              </div>
              <div className="p-3 bg-amber-50 rounded-lg border border-amber-100">
                <div className="text-lg font-bold text-amber-700">
                  {data?.auditSummary.flaggedVotes ?? 0}
                </div>
                <div className="text-[11px] text-amber-700">Ditandai</div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-600">
              <div className="p-3 bg-slate-50 rounded-lg">
                <strong>Rumus Elo &amp; Bradley-Terry:</strong> Expected score <code className="font-mono text-[11px]">1/(1+10^((Rb-Ra)/400))</code>, base <strong>1000</strong>, <strong>K=32</strong>, <code className="font-mono text-[11px]">both_bad</code> tidak dihitung. Snapshot malam hari memakai Bradley-Terry dan menyimpan kolom <code className="font-mono text-[11px]">elo</code> ke SQLite.
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <strong>Aturan Perlindungan:</strong> 1 vote berbobot penuh per sesi/akun per pasangan model dalam 24 jam, batas 30 vote/jam per IP dan 20 vote/jam per akun.
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <strong>Cron Otomatis:</strong> Sinkron katalog tiap <strong>1 jam</strong>, rekalkulasi Bradley-Terry &amp; snapshot tiap <strong>malam</strong>, dan benchmark sampel kecil tiap <strong>minggu</strong>. Deteksi bias/pola (&ge;90% slot sama atau &ge;85% satu model) menurunkan bobot ke 0.15x.
              </div>
            </div>
          </div>

          {/* Internal Benchmark Results */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Hasil Benchmark Internal Terbaru
            </h2>
            {benchmarksQuery.data && benchmarksQuery.data.latestScores.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">Model</th>
                      <th className="px-4 py-2.5">Dataset</th>
                      <th className="px-4 py-2.5 text-right">Skor</th>
                      <th className="px-4 py-2.5 text-right">Lulus</th>
                      <th className="px-4 py-2.5 text-right">Latensi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {benchmarksQuery.data.latestScores.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{s.modelName}</td>
                        <td className="px-4 py-2.5 text-slate-600">{s.dataset}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-violet-700">{s.score}%</td>
                        <td className="px-4 py-2.5 text-right text-slate-600">{s.passed}/{s.total}</td>
                        <td className="px-4 py-2.5 text-right text-slate-500">{s.latencyMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Belum ada hasil benchmark internal. Jalankan sampel di kartu di atas untuk menguji model utama.
              </p>
            )}
          </div>

          {/* External Reference Score Form */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              Impor Skor Eksternal (Referensi ToS)
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!extScore) return;
                addExtMutation.mutate({
                  modelId: extModelId,
                  source: extSource,
                  category: extCategory,
                  score: Number(extScore),
                  eloEquivalent: extElo ? Number(extElo) : undefined,
                  sourceUrl: extUrl || undefined,
                  tosVerified: extTosChecked,
                });
              }}
              className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end"
            >
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600">Model</label>
                <ModelCombobox
                  models={models}
                  selectedModelId={extModelId}
                  onSelect={setExtModelId}
                  label="Select model for external score"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600">Sumber</label>
                <select
                  value={extSource}
                  onChange={(e) => setExtSource(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
                >
                  <option value="LMArena">LMArena</option>
                  <option value="Artificial Analysis">Artificial Analysis</option>
                  <option value="OpenRouter">OpenRouter</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600">Kategori</label>
                <select
                  value={extCategory}
                  onChange={(e) => setExtCategory(e.target.value as LeaderboardCategory)}
                  className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
                >
                  {CATEGORY_TABS.map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600">Skor (0–100)</label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={extScore}
                  onChange={(e) => setExtScore(e.target.value)}
                  placeholder="Contoh: 86.5"
                  className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600">Elo Setara (Opsional)</label>
                <input
                  type="number"
                  value={extElo}
                  onChange={(e) => setExtElo(e.target.value)}
                  placeholder="Contoh: 1345"
                  className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600">URL Referensi (Opsional)</label>
                <input
                  type="url"
                  value={extUrl}
                  onChange={(e) => setExtUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
                />
              </div>
              <label className="md:col-span-2 flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={extTosChecked}
                  onChange={(e) => setExtTosChecked(e.target.checked)}
                />
                <span>Saya telah memeriksa ketentuan layanan (ToS) sumber data eksternal.</span>
              </label>
              <button
                type="submit"
                disabled={addExtMutation.isPending}
                className="h-8 px-4 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-700 rounded-md"
              >
                Simpan Skor Eksternal
              </button>
            </form>

            {externalQuery.data && externalQuery.data.scores.length > 0 && (
              <div className="overflow-x-auto pt-2">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Model</th>
                      <th className="px-3 py-2">Sumber</th>
                      <th className="px-3 py-2">Kategori</th>
                      <th className="px-3 py-2 text-right">Skor</th>
                      <th className="px-3 py-2 text-right">Elo</th>
                      <th className="px-3 py-2 text-center">ToS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {externalQuery.data.scores.map((item) => (
                      <tr key={item.id}>
                        <td className="px-3 py-2 font-medium text-slate-900">{item.modelName}</td>
                        <td className="px-3 py-2 text-slate-600">{item.source}</td>
                        <td className="px-3 py-2 text-slate-600 capitalize">{item.category.replace('_', ' ')}</td>
                        <td className="px-3 py-2 text-right">{item.score}</td>
                        <td className="px-3 py-2 text-right">{item.eloEquivalent ?? '—'}</td>
                        <td className="px-3 py-2 text-center">
                          {item.tosVerified ? 'Verified' : 'Pending'}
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

      {/* TAB 3: Cron Sync, Notifications, Admin Model Table & Persona Inspector */}
      {activeTab === 'admin' && (
        <div className="space-y-6">
          {/* Notifications & Cron Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                  <Bell className="w-4 h-4 text-violet-600" />
                  <span>Notifikasi Pembaruan ({unreadCount} baru)</span>
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => markReadMutation.mutate()}
                    className="text-xs font-medium text-violet-700 hover:underline"
                  >
                    Tandai semua dibaca
                  </button>
                )}
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {notificationsQuery.data && notificationsQuery.data.notifications.length > 0 ? (
                  notificationsQuery.data.notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-3 rounded-lg border text-xs ${
                        n.isRead
                          ? 'bg-slate-50 border-slate-100 text-slate-600'
                          : 'bg-violet-50/70 border-violet-200 text-slate-800'
                      }`}
                    >
                      <div className="font-semibold">{n.title}</div>
                      <div className="mt-0.5">{n.message}</div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-500">Belum ada notifikasi pembaruan.</p>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold text-sm text-slate-900">
                  Cron Sync Katalog Model
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => lmarenaSyncMutation.mutate()}
                    disabled={lmarenaSyncMutation.isPending}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-700 rounded-md"
                  >
                    {lmarenaSyncMutation.isPending ? 'Syncing LMArena...' : 'Sync LMArena'}
                  </button>
                  <button
                    type="button"
                    onClick={() => syncMutation.mutate()}
                    disabled={syncMutation.isPending}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
                  >
                    {syncMutation.isPending ? 'Syncing...' : 'Sync Katalog'}
                  </button>
                  <button
                    type="button"
                    onClick={() => snapshotMutation.mutate()}
                    disabled={snapshotMutation.isPending}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
                  >
                    Snapshot
                  </button>
                </div>
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
                {syncLogsQuery.data?.logs.map((log) => (
                  <div
                    key={log.id}
                    className="p-2.5 bg-slate-50 border border-slate-100 rounded-lg flex items-start justify-between gap-3"
                  >
                    <div>
                      <div className="font-medium text-slate-800">{log.summary}</div>
                      <div className="text-slate-500 mt-0.5">
                        Trigger: {log.triggerType} · +{log.addedCount} / ~{log.updatedCount} / -{log.deprecatedCount}
                      </div>
                    </div>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Admin Model Toggle & Fallback Table */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Dashboard Admin Model &amp; Fallback
                </h2>
                <p className="text-xs text-slate-500">
                  Aktifkan/nonaktifkan model dan atur fallback otomatis untuk versi lama atau nonaktif.
                </p>
              </div>
              <input
                type="text"
                value={adminSearch}
                onChange={(e) => setAdminSearch(e.target.value)}
                placeholder="Cari model admin..."
                className="w-full sm:w-64 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">Model</th>
                    <th className="px-3 py-2.5">Versi / Kategori</th>
                    <th className="px-3 py-2.5">Context</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Fallback Model</th>
                    <th className="px-3 py-2.5 text-right">Aktif</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {adminModelsQuery.data?.models.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900">{m.name}</div>
                        <div className="text-slate-500">{m.provider} · {m.id}</div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">
                        {m.generation ?? m.category ?? 'general'}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-600">
                        {m.contextK}k
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`font-semibold ${
                            m.status === 'Active' ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {m.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="text"
                          defaultValue={m.fallbackModelId ?? ''}
                          placeholder="google/gemini-3-flash-preview"
                          onBlur={(e) => {
                            const val = e.target.value.trim() || null;
                            if (val !== (m.fallbackModelId ?? null)) {
                              toggleModelMutation.mutate({ modelId: m.id, fallbackModelId: val });
                            }
                          }}
                          className="w-52 px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            toggleModelMutation.mutate({
                              modelId: m.id,
                              isEnabled: !m.isEnabled,
                            })
                          }
                          className={`px-2.5 py-1 text-xs font-semibold rounded-md ${
                            m.isEnabled
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          {m.isEnabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Persona & Mode Prompt Inspector */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-violet-600" />
                <h2 className="text-base font-semibold text-slate-900">
                  Inspektor Persona &amp; Modifier Mode
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ModelCombobox
                  models={models}
                  selectedModelId={personaModelId}
                  onSelect={setPersonaModelId}
                  label="Select model to inspect persona"
                />
                <div className="inline-flex p-0.5 bg-slate-100 border border-slate-200 rounded-md">
                  {(['Fast', 'Thinking', 'Reasoning'] as ResponseMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setPersonaMode(mode)}
                      className={`px-2.5 py-1 text-xs font-medium rounded ${
                        personaMode === mode
                          ? 'bg-white text-violet-700 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {personaQuery.data && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="space-y-2 p-4 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="font-semibold text-slate-900">
                    {personaQuery.data.persona.label}
                  </div>
                  {personaQuery.data.persona.sourceFile && (
                    <p className="font-mono text-[11px] text-violet-700">
                      {personaQuery.data.persona.sourceFile}
                    </p>
                  )}
                  <p><strong>Core Personality:</strong> {personaQuery.data.persona.corePersonality}</p>
                  <p><strong>Values:</strong> {personaQuery.data.persona.valueAlignment}</p>
                  <p><strong>Style &amp; Tone:</strong> {personaQuery.data.persona.writingStyleAndTone}</p>
                  <p><strong>Emoji Policy:</strong> {personaQuery.data.persona.emojiPolicy}</p>
                  <p><strong>Markdown &amp; Formatting:</strong> {personaQuery.data.persona.markdownFormatting}</p>
                  <p><strong>Reasoning Signature:</strong> {personaQuery.data.persona.reasoningSignature}</p>
                  <p><strong>Safety &amp; Refusal:</strong> {personaQuery.data.persona.safetyAndRefusal}</p>
                  <p><strong>Humor:</strong> {personaQuery.data.persona.humorStyle}</p>
                  <p><strong>Verbosity:</strong> {personaQuery.data.persona.verbosityLevel}</p>
                  <p><strong>Typical Structure:</strong> {personaQuery.data.persona.typicalResponseStructure}</p>
                </div>
                <pre className="p-4 bg-[#1e1e1e] text-slate-200 rounded-lg overflow-x-auto max-h-80 text-[11px] leading-relaxed font-mono whitespace-pre-wrap">
                  {personaQuery.data.composedPrompt}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
