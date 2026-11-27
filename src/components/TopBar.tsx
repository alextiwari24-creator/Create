import { Plus, Menu } from 'lucide-react';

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

export function TopBar({
  activeTab,
  onSelectTab,
  domainCount,
  activeLiveDomain,
  onCreateNewSite,
  isDrawerOpen,
  onToggleDrawer,
}: TopBarProps) {
  return (
    <header className="h-14 border-b border-slate-200 bg-white px-4 sm:px-5 flex items-center justify-between gap-8 shrink-0">
      {/* Zone 1: Top-left navigation toggle + wordmark */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onToggleDrawer}
          aria-expanded={isDrawerOpen}
          aria-label="Open websites navigation"
          title="Your websites & navigation"
          className="w-10 h-10 -ml-1.5 rounded-lg flex items-center justify-center text-slate-700 hover:text-slate-950 hover:bg-slate-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('builder')}
          className="text-lg font-semibold tracking-tight text-slate-950 font-display whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          DomainCraft
        </button>
      </div>

      {/* Zone 2: Clean single-line navigation links */}
      <nav aria-label="Workspace navigation" className="flex items-center gap-6">
        <button
          type="button"
          onClick={() => onSelectTab('builder')}
          className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
            activeTab === 'builder'
              ? 'border-blue-600 text-slate-950'
              : 'border-transparent text-slate-600 hover:text-slate-950'
          }`}
        >
          Site Builder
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
          My Domains ({domainCount})
        </button>

        {activeLiveDomain && (
          <a
            href={`/s/${encodeURIComponent(activeLiveDomain)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:inline-block py-1.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 border-transparent text-slate-600 hover:text-blue-600 transition-colors"
          >
            Live Site
          </a>
        )}
      </nav>

      {/* Zone 3: Single primary action */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onCreateNewSite}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>New Domain</span>
        </button>
      </div>
    </header>
  );
}
