import { Brain, Cpu, Eye, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { filterModels, formatPricePerM } from '../../shared/modelsCatalog.ts';
import type { AIModelInfo } from '../../shared/types.ts';

interface ModelLibraryPageProps {
  models: AIModelInfo[];
  providers?: string[];
  onStartChatWithModel: (modelId: string) => void;
}

export function ModelLibraryPage({
  models,
  onStartChatWithModel,
}: ModelLibraryPageProps) {
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(60);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(
    () =>
      filterModels(models, {
        query,
      }),
    [models, query],
  );

  const displayed = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount],
  );

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || displayed.length >= filtered.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(filtered.length, prev + 60));
        }
      },
      { rootMargin: '400px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [displayed.length, filtered.length]);

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
      {/* Header matching reference Model Library */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Model Library
          </h1>
          <p className="text-slate-500 mt-1 text-sm sm:text-base">
            Browse and search the entire arsenal of AI capabilities.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleCount(60);
            }}
            placeholder="Search models..."
            aria-label="Search models"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500"
          />
        </div>
      </div>

      {/* Grid matching reference card structure */}
      {filtered.length === 0 ? (
        <div className="p-12 bg-white border border-slate-200 rounded-xl text-center space-y-3">
          <p className="text-sm font-medium text-slate-700">
            No models match &ldquo;{query}&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setVisibleCount(60);
            }}
            className="px-4 py-2 text-xs font-medium text-violet-700 bg-violet-50 rounded-lg hover:bg-violet-100"
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {displayed.map((model, idx) => {
            const hasVision = model.capabilities.includes('Vision');
            const hasThinking = model.capabilities.includes('Thinking');
            const isActive = model.status === 'Active';

            return (
              <div
                key={`${model.id}::${idx}`}
                onClick={isActive ? () => onStartChatWithModel(model.id) : undefined}
                role={isActive ? 'button' : undefined}
                tabIndex={isActive ? 0 : undefined}
                onKeyDown={
                  isActive
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onStartChatWithModel(model.id);
                        }
                      }
                    : undefined
                }
                className={`flex flex-col bg-white border border-slate-200 rounded-xl shadow-xs hover:border-violet-400/60 transition-colors p-6 ${
                  isActive ? 'cursor-pointer' : ''
                }`}
              >
                <div className="flex flex-col space-y-1.5">
                  <div className="flex justify-between items-start">
                    <span className="inline-flex items-center rounded-md border border-slate-200 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-800 mb-2">
                      {model.provider}
                    </span>
                    <div
                      className={`w-2 h-2 rounded-full ${
                        isActive ? 'bg-green-500' : 'bg-red-500'
                      }`}
                      title={model.status}
                    />
                  </div>

                  <h2 className="font-semibold tracking-tight text-xl text-slate-900 leading-snug">
                    {model.name}
                  </h2>

                  <p className="text-sm text-slate-500 line-clamp-2 min-h-[40px]">
                    {model.description || model.slogan || 'No description available.'}
                  </p>
                </div>

                <div className="flex-1 flex flex-col justify-end space-y-4 pt-4">
                  <div className="flex flex-wrap gap-2">
                    {hasVision && (
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                        <Eye className="w-3 h-3 mr-1" aria-hidden="true" />
                        Vision
                      </span>
                    )}
                    {hasThinking && (
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                        <Brain className="w-3 h-3 mr-1" aria-hidden="true" />
                        Thinking
                      </span>
                    )}
                    {model.contextK > 0 && (
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 tabular-nums">
                        <Cpu className="w-3 h-3 mr-1" aria-hidden="true" />
                        {model.contextK}k Context
                      </span>
                    )}
                  </div>

                  <div className="text-xs text-slate-500 flex justify-between border-t border-slate-100 pt-4 tabular-nums">
                    <span>Input: {formatPricePerM(model.inputPricePerM)}</span>
                    <span>Output: {formatPricePerM(model.outputPricePerM)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {displayed.length < filtered.length && (
        <div ref={sentinelRef} className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + 60)}
            className="px-5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-50 shadow-xs"
          >
            Load More ({filtered.length - displayed.length} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
