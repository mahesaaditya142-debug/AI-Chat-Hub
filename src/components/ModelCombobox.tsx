import { Check, ChevronsUpDown, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AIModelInfo } from '../../shared/types.ts';

interface ModelComboboxProps {
  models: AIModelInfo[];
  selectedModelId: string;
  onSelect: (modelId: string) => void;
  label?: string;
  align?: 'left' | 'right';
}

function getCategoryBadgeClasses(category?: string): string {
  switch (category) {
    case 'flagship':
      return 'bg-purple-500/15 text-purple-600';
    case 'thinking':
      return 'bg-blue-500/15 text-blue-600';
    case 'reasoning':
      return 'bg-indigo-500/15 text-indigo-600';
    case 'fast':
      return 'bg-green-500/15 text-green-600';
    case 'code':
      return 'bg-orange-500/15 text-orange-600';
    case 'vision':
      return 'bg-pink-500/15 text-pink-600';
    case 'balanced':
      return 'bg-teal-500/15 text-teal-600';
    default:
      return 'bg-slate-100 text-slate-600';
  }
}

export function ModelCombobox({
  models,
  selectedModelId,
  onSelect,
  label = 'Select AI model',
  align = 'left',
}: ModelComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [renderLimit, setRenderLimit] = useState(120);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selectedModel = useMemo(
    () => models.find((m) => m.id === selectedModelId),
    [models, selectedModelId],
  );

  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        (m.provider || '').toLowerCase().includes(q) ||
        (m.category || '').toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q),
    );
  }, [models, query]);

  const visibleModels = useMemo(
    () => filteredModels.slice(0, renderLimit),
    [filteredModels, renderLimit],
  );

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setRenderLimit(120);
    setTimeout(() => inputRef.current?.focus(), 40);
    const onOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 160) {
      setRenderLimit((prev) =>
        prev >= filteredModels.length ? prev : Math.min(filteredModels.length, prev + 160),
      );
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((prev) => !prev)}
        className="w-full sm:w-64 max-w-full flex items-center justify-between gap-2 h-8 px-3 text-xs font-normal text-left text-slate-900 bg-white border border-slate-200 rounded-md shadow-xs hover:bg-slate-50 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
      >
        <span className="truncate">
          {selectedModel ? selectedModel.name : 'Pilih model...'}
        </span>
        <ChevronsUpDown
          className="ml-2 h-3 w-3 shrink-0 opacity-50"
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Available models"
          style={{ maxHeight: 'min(520px, 70vh)' }}
          className={`absolute z-40 mt-1 w-[340px] max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-md shadow-md flex flex-col overflow-hidden ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="shrink-0 flex items-center border-b border-slate-200 px-3 py-2 gap-2 bg-white z-10">
            <Search
              className="h-3.5 w-3.5 text-slate-400 shrink-0"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setRenderLimit(120);
              }}
              placeholder={`Cari dari ${models.length} model...`}
              aria-label="Search models"
              className="flex-1 h-7 border-0 p-0 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none bg-transparent"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setRenderLimit(120);
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="text-slate-400 hover:text-slate-800 text-xs"
              >
                ✕
              </button>
            )}
          </div>

          <div className="shrink-0 px-3 py-1.5 text-[10px] text-slate-500 border-b border-slate-200 bg-slate-50/70 tabular-nums">
            {filteredModels.length === models.length
              ? `${models.length} model tersedia`
              : `${filteredModels.length} dari ${models.length} model`}
          </div>

          <div
            ref={listRef}
            onScroll={handleListScroll}
            className="overflow-y-auto flex-1 min-h-0"
          >
            {filteredModels.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Tidak ada model ditemukan
              </div>
            ) : (
              visibleModels.map((model, idx) => {
                const isSelected = model.id === selectedModelId;
                return (
                  <button
                    key={`${model.id}::${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelect(model.id);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-100 transition-colors ${
                      isSelected ? 'bg-slate-100' : ''
                    }`}
                  >
                    <Check
                      className={`h-3.5 w-3.5 shrink-0 text-violet-600 ${
                        isSelected ? 'opacity-100' : 'opacity-0'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-medium text-slate-900 truncate">
                        {model.name}
                      </div>
                      {model.provider && (
                        <div className="text-[10px] text-slate-500 truncate">
                          {model.provider}
                        </div>
                      )}
                    </div>
                    {model.category && (
                      <span
                        className={`shrink-0 text-[9px] px-1.5 py-0.5 rounded-full font-medium capitalize ${getCategoryBadgeClasses(
                          model.category,
                        )}`}
                      >
                        {model.category}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
