import { useEffect, useRef, useState } from 'react';
import { Plus, Menu, LogOut, ChevronDown, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export type WorkspaceTab = 'builder' | 'domains';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  domainCount: number;
  activeLiveDomain?: string | null;
  onCreateNewSite: () => void;
  isDrawerOpen: boolean;
  onToggleDrawer: () => void;
}

function GoogleLogoMark() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function TopBar({
  activeTab,
  onSelectTab,
  domainCount,
  activeLiveDomain,
  onCreateNewSite,
  isDrawerOpen,
  onToggleDrawer,
}: TopBarProps) {
  const {
    user,
    authReady,
    isSigningIn,
    syncedSiteIds,
    signInWithGoogle,
    signOutUser,
  } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const userInitial = (
    user?.displayName?.[0] ||
    user?.email?.[0] ||
    'G'
  ).toUpperCase();

  return (
    <header className="h-14 border-b border-slate-200 bg-white px-4 sm:px-5 flex items-center justify-between gap-4 sm:gap-8 shrink-0">
      {/* Zone 1: Top-left navigation toggle + Google AI Studio-style wordmark */}
      <div className="flex items-center gap-2.5 shrink-0 min-w-0">
        <button
          type="button"
          onClick={onToggleDrawer}
          aria-expanded={isDrawerOpen}
          aria-label="Open apps navigation"
          title="Your apps & navigation"
          className="w-9 h-9 -ml-1 rounded-lg flex items-center justify-center text-slate-700 hover:text-slate-950 hover:bg-slate-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('builder')}
          className="flex items-center gap-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded shrink-0"
        >
          <span className="text-base sm:text-lg font-semibold tracking-tight text-slate-950 font-display whitespace-nowrap">
            DomainCraft
          </span>
          <span className="hidden sm:inline-block text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5 leading-none">
            Studio
          </span>
        </button>

        {activeLiveDomain && (
          <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-mono text-slate-500 pl-2 border-l border-slate-200 truncate max-w-[200px]">
            {activeLiveDomain}
          </span>
        )}
      </div>

      {/* Zone 2: Clean single-line navigation links */}
      <nav aria-label="Workspace navigation" className="flex items-center gap-4 sm:gap-6">
        <button
          type="button"
          onClick={() => onSelectTab('builder')}
          className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
            activeTab === 'builder'
              ? 'border-blue-600 text-slate-950'
              : 'border-transparent text-slate-600 hover:text-slate-950'
          }`}
        >
          Build
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('domains')}
          className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
            activeTab === 'domains'
              ? 'border-blue-600 text-slate-950'
              : 'border-transparent text-slate-600 hover:text-slate-950'
          }`}
        >
          My Apps ({domainCount})
        </button>

        {activeLiveDomain && (
          <a
            href={`/s/${encodeURIComponent(activeLiveDomain)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:inline-block py-1.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 border-transparent text-slate-600 hover:text-blue-600 transition-colors"
          >
            Live App
          </a>
        )}
      </nav>

      {/* Zone 3: New App + Google Login */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onCreateNewSite}
          className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">New App</span>
          <span className="sm:hidden">New</span>
        </button>

        {authReady && user ? (
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-label="Google account menu"
              className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 transition-colors cursor-pointer shrink-0"
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Google avatar'}
                  referrerPolicy="no-referrer"
                  className="w-6 h-6 rounded-full object-cover border border-slate-200"
                />
              ) : (
                <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-semibold flex items-center justify-center">
                  {userInitial}
                </span>
              )}
              <span className="hidden md:inline text-xs font-medium text-slate-800 max-w-[120px] truncate">
                {user.displayName || user.email}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 bg-white shadow-lg p-3 z-50 space-y-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Google avatar'}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <span className="w-9 h-9 rounded-full bg-blue-600 text-white text-sm font-semibold flex items-center justify-center shrink-0">
                      {userInitial}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-950 truncate">
                      {user.displayName || 'Google User'}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {user.email}
                    </div>
                  </div>
                </div>

                <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    <span>Google Sync Active</span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-800">
                    {syncedSiteIds.length} synced
                  </span>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    setMenuOpen(false);
                    await signOutUser();
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 hover:text-red-700 hover:bg-red-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            disabled={!authReady || isSigningIn}
            onClick={() => void signInWithGoogle()}
            className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <GoogleLogoMark />
            <span className="hidden sm:inline">
              {isSigningIn ? 'Signing in...' : 'Sign in with Google'}
            </span>
            <span className="sm:hidden">{isSigningIn ? '...' : 'Sign in'}</span>
          </button>
        )}
      </div>
    </header>
  );
}
