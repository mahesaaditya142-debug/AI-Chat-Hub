import { ArrowRight, Columns2, MessageSquare, Sparkles, Swords, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AppRoute } from '../components/Sidebar.tsx';

interface HomePageProps {
  stats: {
    totalModels: number;
    activeModels: number;
    providerCount: number;
  };
  onNavigate: (route: AppRoute) => void;
}

function useAnimatedCounter(target: number, durationMs = 700): number {
  const [value, setValue] = useState(target);

  useEffect(() => {
    if (target <= 0) {
      setValue(0);
      return;
    }
    const start = performance.now();
    const initial = Math.max(0, Math.round(target * 0.4));
    let frameId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(initial + (target - initial) * eased));
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [target, durationMs]);

  return value;
}

export function HomePage({ stats, onNavigate }: HomePageProps) {
  const totalCount = useAnimatedCounter(stats.totalModels);
  const activeCount = useAnimatedCounter(stats.activeModels);
  const providerCount = useAnimatedCounter(stats.providerCount);

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 sm:px-6 lg:px-8 space-y-8">
      {/* Hero Section */}
      <section className="text-center py-10 sm:py-12 px-6 relative overflow-hidden rounded-3xl border border-violet-200/80 bg-white shadow-xs">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(124,58,237,0.08),transparent_68%)] pointer-events-none"
        />
        <div className="relative z-10 space-y-5 max-w-3xl mx-auto">
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-slate-900 text-balance">
            The Ultimate{' '}
            <span className="bg-clip-text text-transparent bg-gradient-to-r from-violet-600 to-purple-400">
              AI Arena
            </span>
          </h1>
          <p className="text-base sm:text-xl text-slate-600 max-w-2xl mx-auto leading-relaxed">
            Chat, compare, and battle with the world&apos;s most powerful AI models. All in one sleek command center.
          </p>
          <div className="flex flex-wrap justify-center gap-4 pt-3">
            <a
              href="/chat"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/chat');
              }}
              className="inline-flex items-center justify-center gap-2 h-11 px-8 rounded-full text-sm font-semibold bg-violet-600 text-white shadow-sm hover:bg-violet-700 transition-colors whitespace-nowrap"
            >
              <span>Start Chatting</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </a>
            <a
              href="/models"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/models');
              }}
              className="inline-flex items-center justify-center gap-2 h-11 px-8 rounded-full text-sm font-semibold bg-white text-slate-800 border border-slate-200 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <span>Explore Library</span>
            </a>
          </div>
        </div>
      </section>

      {/* Modes of Engagement */}
      <section className="space-y-6">
        <div className="flex items-center gap-2.5">
          <Zap className="w-5 h-5 text-violet-600" aria-hidden="true" />
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Modes of Engagement
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <a
            href="/chat"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/chat');
            }}
            className="group flex flex-col justify-between p-6 bg-white border border-slate-200 rounded-2xl shadow-xs hover:border-violet-300 hover:shadow-md transition-all"
          >
            <div className="space-y-4">
              <div className="w-11 h-11 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center">
                <MessageSquare className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-semibold text-slate-900">
                  Direct Chat
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  One-on-one conversation with the model of your choice.
                </p>
              </div>
            </div>
            <div className="pt-6 flex items-center justify-between text-sm font-medium text-slate-800 group-hover:text-violet-700">
              <span>Enter</span>
              <ArrowRight
                className="w-4 h-4 transition-transform group-hover:translate-x-1"
                aria-hidden="true"
              />
            </div>
          </a>

          <a
            href="/battle"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/battle');
            }}
            className="group flex flex-col justify-between p-6 bg-white border border-slate-200 rounded-2xl shadow-xs hover:border-violet-300 hover:shadow-md transition-all"
          >
            <div className="space-y-4">
              <div className="w-11 h-11 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center">
                <Swords className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-semibold text-slate-900">
                  Battle Arena
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Two anonymous models compete. You vote for the winner.
                </p>
              </div>
            </div>
            <div className="pt-6 flex items-center justify-between text-sm font-medium text-slate-800 group-hover:text-violet-700">
              <span>Enter</span>
              <ArrowRight
                className="w-4 h-4 transition-transform group-hover:translate-x-1"
                aria-hidden="true"
              />
            </div>
          </a>

          <a
            href="/compare"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/compare');
            }}
            className="group flex flex-col justify-between p-6 bg-white border border-slate-200 rounded-2xl shadow-xs hover:border-violet-300 hover:shadow-md transition-all"
          >
            <div className="space-y-4">
              <div className="w-11 h-11 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center">
                <Columns2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-semibold text-slate-900">
                  Side-by-Side
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Compare outputs from two specific models simultaneously.
                </p>
              </div>
            </div>
            <div className="pt-6 flex items-center justify-between text-sm font-medium text-slate-800 group-hover:text-violet-700">
              <span>Enter</span>
              <ArrowRight
                className="w-4 h-4 transition-transform group-hover:translate-x-1"
                aria-hidden="true"
              />
            </div>
          </a>
        </div>
      </section>

      {/* The Arsenal */}
      <section className="p-8 bg-white border border-slate-200 rounded-3xl shadow-xs space-y-6">
        <div className="flex items-center justify-center gap-2">
          <Sparkles className="w-5 h-5 text-violet-600" aria-hidden="true" />
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            The Arsenal
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="py-4 sm:py-0 text-center space-y-1">
            <div className="text-4xl font-extrabold text-violet-600 tabular-nums">
              {totalCount}
            </div>
            <div className="text-xs font-semibold tracking-wider uppercase text-slate-500">
              Total Models
            </div>
          </div>
          <div className="py-4 sm:py-0 text-center space-y-1">
            <div className="text-4xl font-extrabold text-violet-600 tabular-nums">
              {activeCount}
            </div>
            <div className="text-xs font-semibold tracking-wider uppercase text-slate-500">
              Active Now
            </div>
          </div>
          <div className="py-4 sm:py-0 text-center space-y-1">
            <div className="text-4xl font-extrabold text-violet-600 tabular-nums">
              {providerCount}
            </div>
            <div className="text-xs font-semibold tracking-wider uppercase text-slate-500">
              Providers
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
