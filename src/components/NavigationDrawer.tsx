import { useEffect, useState } from 'react';
import {
  X,
  Plus,
  Globe,
  ExternalLink,
  Search,
  Layers,
  Pencil,
  LogOut,
} from 'lucide-react';
import type { DomainSite } from '../types';
import { useAuth } from '../contexts/AuthContext';

interface NavigationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  domains: DomainSite[];
  activeSiteId: string | null;
  onSelectSite: (site: DomainSite) => void;
  onCreateNewSite: () => void;
  onOpenAllDomains: () => void;
}

export function NavigationDrawer({
  isOpen,
  onClose,
  domains,
  activeSiteId,
  onSelectSite,
  onCreateNewSite,
  onOpenAllDomains,
}: NavigationDrawerProps) {
  const [query, setQuery] = useState('');
  const { user, authReady, isSigningIn, signInWithGoogle, signOutUser } = useAuth();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const filtered = domains.filter(
    (site) =>
      site.fullDomain.toLowerCase().includes(query.toLowerCase()) ||
      site.title.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex">
      {/* Backdrop */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 bg-slate-950/25 backdrop-blur-[1px] transition-opacity"
      />

      {/* Drawer Panel */}
      <aside
        aria-label="Your websites navigation"
        className="relative z-10 w-80 max-w-[85vw] h-full bg-white border-r border-slate-200 shadow-xl flex flex-col"
      >
        {/* Drawer Header */}
        <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <span className="text-base font-semibold tracking-tight text-slate-950 font-display">
            DomainCraft
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-950 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Primary Workspace Actions */}
        <div className="p-3 border-b border-slate-200 space-y-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              onCreateNewSite();
              onClose();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>New App</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenAllDomains();
              onClose();
            }}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-slate-700 hover:text-slate-950 hover:bg-slate-100 text-sm font-medium transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <Layers className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <span>Manage All Apps</span>
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {domains.length}
            </span>
          </button>
        </div>

        {/* Search Websites */}
        {domains.length > 0 && (
          <div className="px-3 pt-3 pb-2 shrink-0">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search your apps..."
                className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-950 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600"
              />
            </div>
          </div>
        )}

        {/* Saved Websites List */}
        <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
          <div className="px-2 py-1 text-xs font-medium text-slate-500">
            My Apps
          </div>

          {domains.length === 0 ? (
            <div className="px-3 py-6 text-center space-y-2">
              <p className="text-xs text-slate-600 leading-relaxed">
                Your generated websites and custom domains will appear here so you can view or update them anytime.
              </p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-3 py-6 text-center">
              <p className="text-xs text-slate-500">
                No websites match "{query}".
              </p>
            </div>
          ) : (
            filtered.map((site) => {
              const isActive = site.id === activeSiteId;
              return (
                <div
                  key={site.id}
                  className={`group rounded-lg border transition-colors ${
                    isActive
                      ? 'border-blue-200 bg-blue-50/70'
                      : 'border-transparent hover:border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 p-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSite(site);
                        onClose();
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        <Globe
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isActive ? 'text-blue-600' : 'text-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                        <span
                          className={`text-xs font-mono font-semibold truncate ${
                            isActive ? 'text-blue-950' : 'text-slate-900'
                          }`}
                        >
                          {site.fullDomain}
                        </span>
                      </div>

                      <div className="text-xs text-slate-700 truncate mt-1 pl-5">
                        {site.title}
                      </div>

                      <div className="text-[11px] text-slate-500 mt-0.5 pl-5 flex items-center gap-1.5 tabular-nums">
                        <span>v{site.revisions.length || 1}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {new Date(site.updatedAt).toLocaleDateString(
                            undefined,
                            {
                              month: 'short',
                              day: 'numeric',
                            }
                          )}
                        </span>
                        {isActive && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-blue-700 font-medium">
                              Active
                            </span>
                          </>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSite(site);
                          onClose();
                        }}
                        title="Open to preview and update"
                        aria-label={`Open and update ${site.fullDomain}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-slate-950 hover:bg-white transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      <a
                        href={`/s/${encodeURIComponent(site.fullDomain)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Visit ${site.fullDomain}`}
                        aria-label={`Visit live site ${site.fullDomain}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-blue-600 hover:bg-white transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Google Account Footer */}
        <div className="p-3 border-t border-slate-200 bg-slate-50/80 shrink-0">
          {authReady && user ? (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Google avatar'}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <span className="w-8 h-8 rounded-full bg-blue-600 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                    {(user.displayName?.[0] || user.email?.[0] || 'G').toUpperCase()}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 truncate">
                    {user.displayName || 'Google Account'}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {user.email}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void signOutUser()}
                title="Sign out"
                aria-label="Sign out of Google account"
                className="p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!authReady || isSigningIn}
              onClick={() => void signInWithGoogle()}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
