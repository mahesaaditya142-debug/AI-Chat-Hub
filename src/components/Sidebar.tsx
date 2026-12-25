import {
  Columns2,
  Database,
  History,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  Swords,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import type { AuthUser } from '../../shared/types.ts';

export type AppRoute =
  | '/'
  | '/chat'
  | '/battle'
  | '/compare'
  | '/models'
  | '/leaderboard'
  | '/history'
  | '/settings'
  | '/login';

interface SidebarProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  user: AuthUser | null;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{
  route: AppRoute;
  label: string;
  icon: typeof MessageSquare;
}> = [
  { route: '/chat', label: 'Direct Chat', icon: MessageSquare },
  { route: '/battle', label: 'Battle Arena', icon: Swords },
  { route: '/compare', label: 'Compare Models', icon: Columns2 },
  { route: '/models', label: 'Model Library', icon: Database },
  { route: '/leaderboard', label: 'Leaderboard', icon: Trophy },
  { route: '/history', label: 'History', icon: History },
  { route: '/settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  currentRoute,
  onNavigate,
  user,
  onLogout,
}: SidebarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleNavClick = (
    e: React.MouseEvent<HTMLAnchorElement | HTMLButtonElement>,
    route: AppRoute,
  ) => {
    e.preventDefault();
    setMobileOpen(false);
    onNavigate(route);
  };

  const navContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-64 shrink-0">
      <div className="h-14 px-5 border-b border-slate-200 flex items-center justify-between">
        <a
          href="/"
          onClick={(e) => handleNavClick(e, '/')}
          className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-violet-600 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-md"
        >
          <Zap className="w-5 h-5 fill-violet-600 text-violet-600" aria-hidden="true" />
          <span>AI Chat Hub</span>
        </a>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="md:hidden p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = currentRoute === item.route;
          return (
            <a
              key={item.route}
              href={item.route}
              onClick={(e) => handleNavClick(e, item.route)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                isActive
                  ? 'bg-violet-50 text-violet-700 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-medium'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </a>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200">
        {user ? (
          <div className="space-y-2">
            <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-xs font-semibold text-slate-900 truncate">
                {user.displayName}
              </p>
              <p className="text-xs text-slate-500 truncate">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onLogout();
              }}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={(e) => handleNavClick(e, '/login')}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-200 rounded-lg shadow-xs hover:bg-slate-50 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <LogIn className="w-4 h-4" aria-hidden="true" />
            <span>Log In</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex shrink-0 h-screen sticky top-0">
        {navContent}
      </aside>

      {/* Mobile Top Bar (< 15% mobile height) */}
      <header className="md:hidden sticky top-0 z-30 h-14 px-4 bg-white border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
        <a
          href="/"
          onClick={(e) => handleNavClick(e, '/')}
          className="inline-flex items-center gap-2 text-base font-bold tracking-tight text-violet-600 whitespace-nowrap shrink-0"
        >
          <Zap className="w-5 h-5 fill-violet-600 text-violet-600" aria-hidden="true" />
          <span>AI Chat Hub</span>
        </a>
        <div className="flex items-center gap-2 shrink-0">
          {!user && (
            <button
              type="button"
              onClick={(e) => handleNavClick(e, '/login')}
              className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg whitespace-nowrap"
            >
              Log In
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="p-2 rounded-lg text-slate-700 hover:bg-slate-100"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <button
            type="button"
            aria-label="Close menu backdrop"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-slate-900/40"
          />
          <div className="relative z-10 h-full">{navContent}</div>
        </div>
      )}
    </>
  );
}
