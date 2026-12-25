import { useEffect, useState } from 'react';
import {
  DEFAULT_COMPARE_SECONDARY_ID,
  DEFAULT_MODEL_ID,
  MODELS_CATALOG,
  getCatalogStats,
} from '../shared/modelsCatalog.ts';
import type {
  AIModelInfo,
  AuthUser,
  ConversationMode,
  UserSettings,
} from '../shared/types.ts';
import { Sidebar, type AppRoute } from './components/Sidebar.tsx';
import {
  fetchCurrentUser,
  fetchModels,
  fetchSettings,
  setAuthToken,
} from './lib/api.ts';
import { BattleArenaPage } from './pages/BattleArenaPage.tsx';
import { CompareModelsPage } from './pages/CompareModelsPage.tsx';
import { DirectChatPage } from './pages/DirectChatPage.tsx';
import { HistoryPage } from './pages/HistoryPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { LeaderboardPage } from './pages/LeaderboardPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { ModelLibraryPage } from './pages/ModelLibraryPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';

function parseRouteFromLocation(): {
  route: AppRoute;
  convId?: string;
  modelId?: string;
} {
  const pathname = window.location.pathname;
  const search = new URLSearchParams(window.location.search);
  const convId = search.get('id') || undefined;
  const modelId = search.get('model') || undefined;

  if (
    pathname === '/chat' ||
    pathname === '/battle' ||
    pathname === '/compare' ||
    pathname === '/models' ||
    pathname === '/leaderboard' ||
    pathname === '/history' ||
    pathname === '/settings' ||
    pathname === '/login'
  ) {
    return { route: pathname, convId, modelId };
  }
  return { route: '/', convId, modelId };
}

const ROUTE_TITLES: Record<AppRoute, string> = {
  '/': 'AI Chat Hub — AI Chat Hub',
  '/chat': 'Direct Chat — AI Chat Hub',
  '/battle': 'Battle Arena — AI Chat Hub',
  '/compare': 'Compare Models — AI Chat Hub',
  '/models': 'Model Library — AI Chat Hub',
  '/leaderboard': 'Leaderboard — AI Chat Hub',
  '/history': 'History — AI Chat Hub',
  '/settings': 'Settings — AI Chat Hub',
  '/login': 'Sign in — AI Chat Hub',
};

export default function App() {
  const initialLocation = parseRouteFromLocation();
  const [route, setRoute] = useState<AppRoute>(initialLocation.route);
  const [activeConvId, setActiveConvId] = useState<string | undefined>(
    initialLocation.convId,
  );
  const [preselectedModelId, setPreselectedModelId] = useState<
    string | undefined
  >(initialLocation.modelId);

  const initialStats = getCatalogStats(MODELS_CATALOG);
  const [models, setModels] = useState<AIModelInfo[]>(MODELS_CATALOG);
  const [stats, setStats] = useState(initialStats);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<UserSettings>({
    defaultModelId: DEFAULT_MODEL_ID,
    defaultResponseMode: 'Fast',
    defaultSystemPrompt: '',
  });

  useEffect(() => {
    document.title = ROUTE_TITLES[route];
  }, [route]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseRouteFromLocation();
      setRoute(parsed.route);
      setActiveConvId(parsed.convId);
      setPreselectedModelId(parsed.modelId);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    fetchModels()
      .then((res) => {
        if (res.models.length > 0) {
          setModels(res.models);
          setStats(res.stats);
        }
      })
      .catch(() => {
        // Initial static catalog remains available if offline
      });

    fetchCurrentUser()
      .then((u) => setUser(u))
      .catch(() => setUser(null));

    fetchSettings()
      .then((s) => setSettings(s))
      .catch(() => {});
  }, []);

  const navigate = (
    nextRoute: AppRoute,
    options?: { convId?: string; modelId?: string },
  ) => {
    const params = new URLSearchParams();
    if (options?.convId) params.set('id', options.convId);
    if (options?.modelId) params.set('model', options.modelId);
    const query = params.toString();
    const targetUrl = `${nextRoute}${query ? `?${query}` : ''}`;

    window.history.pushState({}, '', targetUrl);
    setRoute(nextRoute);
    setActiveConvId(options?.convId);
    setPreselectedModelId(options?.modelId);
  };

  const handleOpenConversation = (mode: ConversationMode, id: string) => {
    const targetRoute: AppRoute =
      mode === 'battle'
        ? '/battle'
        : mode === 'compare'
          ? '/compare'
          : '/chat';
    navigate(targetRoute, { convId: id });
  };

  const handleStartChatWithModel = (modelId: string) => {
    navigate('/chat', { modelId });
  };

  const handleAuthSuccess = (authedUser: AuthUser) => {
    setUser(authedUser);
    fetchSettings()
      .then((s) => setSettings(s))
      .catch(() => {});
    navigate('/');
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    fetchSettings()
      .then((s) => setSettings(s))
      .catch(() => {});
    navigate('/');
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#F9F9FA] text-slate-900">
      <Sidebar
        currentRoute={route}
        onNavigate={(next) => navigate(next)}
        user={user}
        onLogout={handleLogout}
      />

      <main className="flex-1 min-w-0">
        {route === '/' && (
          <HomePage stats={stats} onNavigate={(next) => navigate(next)} />
        )}
        {route === '/chat' && (
          <DirectChatPage
            key={`chat-${activeConvId ?? 'new'}`}
            models={models}
            defaultModelId={settings.defaultModelId}
            defaultResponseMode={settings.defaultResponseMode}
            initialConversationId={activeConvId}
            initialModelId={preselectedModelId}
          />
        )}
        {route === '/battle' && (
          <BattleArenaPage
            key={`battle-${activeConvId ?? 'new'}`}
            initialConversationId={activeConvId}
          />
        )}
        {route === '/compare' && (
          <CompareModelsPage
            key={`compare-${activeConvId ?? 'new'}`}
            models={models}
            defaultModelAId={settings.defaultModelId}
            defaultModelBId={DEFAULT_COMPARE_SECONDARY_ID}
            initialConversationId={activeConvId}
          />
        )}
        {route === '/models' && (
          <ModelLibraryPage
            models={models}
            providers={stats.providers}
            onStartChatWithModel={handleStartChatWithModel}
          />
        )}
        {route === '/leaderboard' && (
          <LeaderboardPage models={models} />
        )}
        {route === '/history' && (
          <HistoryPage
            onOpenConversation={handleOpenConversation}
            onNavigate={(next) => navigate(next)}
          />
        )}
        {route === '/settings' && (
          <SettingsPage
            models={models}
            settings={settings}
            onSettingsChange={setSettings}
          />
        )}
        {route === '/login' && (
          <LoginPage onAuthSuccess={handleAuthSuccess} />
        )}
      </main>
    </div>
  );
}
