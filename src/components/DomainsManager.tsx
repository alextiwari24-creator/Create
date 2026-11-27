import { useState } from 'react';
import {
  Search,
  ExternalLink,
  Download,
  Trash2,
  Pencil,
  Check,
  X,
  Plus,
} from 'lucide-react';
import type { DomainSite } from '../types';
import { TLD_OPTIONS } from '../data/starters';

interface DomainsManagerProps {
  domains: DomainSite[];
  onOpenInBuilder: (site: DomainSite) => void;
  onRenameDomain: (
    id: string,
    domainName: string,
    tld: string
  ) => Promise<void>;
  onDeleteDomain: (id: string) => Promise<void>;
  onCreateNew: () => void;
}

export function DomainsManager({
  domains,
  onOpenInBuilder,
  onRenameDomain,
  onDeleteDomain,
  onCreateNew,
}: DomainsManagerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [tldFilter, setTldFilter] = useState<'all' | '.com' | '.org' | '.ai' | 'other'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editTld, setEditTld] = useState('.com');
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = domains.filter((site) => {
    const matchesSearch =
      site.fullDomain.toLowerCase().includes(searchQuery.toLowerCase()) ||
      site.title.toLowerCase().includes(searchQuery.toLowerCase());
    if (!matchesSearch) return false;

    if (tldFilter === 'all') return true;
    if (tldFilter === 'other') {
      return !['.com', '.org', '.ai'].includes(site.tld);
    }
    return site.tld === tldFilter;
  });

  const startEditing = (site: DomainSite) => {
    setEditingId(site.id);
    setEditName(site.domainName);
    setEditTld(site.tld);
    setEditError(null);
  };

  const handleSaveRename = async (id: string) => {
    try {
      setEditError(null);
      await onRenameDomain(id, editName, editTld);
      setEditingId(null);
    } catch (error) {
      setEditError(
        error instanceof Error ? error.message : 'Unable to update domain.'
      );
    }
  };

  const handleDownload = (site: DomainSite) => {
    const blob = new Blob([site.html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${site.fullDomain}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950 font-display">
              Custom Domains
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Unlimited free domains across .com, .org, .ai, and custom extensions.
            </p>
          </div>

          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Create Free Domain</span>
          </button>
        </div>

        {/* Search + Filter Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter domains or titles..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-950 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            {(
              [
                ['all', 'All'],
                ['.com', '.com'],
                ['.org', '.org'],
                ['.ai', '.ai'],
                ['other', 'Other'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setTldFilter(value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tldFilter === value
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Domains List */}
        {domains.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-12 text-center space-y-3">
            <h2 className="text-base font-semibold text-slate-950 font-display">
              No custom domains created yet
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Generate your first AI website with any .com, .org, or .ai domain and your own photos, videos, or files.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onCreateNew}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                <span>Open Site Builder</span>
              </button>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <p className="text-sm text-slate-600">
              No domains match your current filter.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200 overflow-hidden">
            {filtered.map((site) => {
              const isEditing = editingId === site.id;
              const isDeleting = confirmDeleteId === site.id;
              const candidateName =
                editName
                  .toLowerCase()
                  .replace(/[^a-z0-9-]/g, '-')
                  .replace(/-+/g, '-')
                  .replace(/^-|-$/g, '') || 'mysite';
              const candidateTld = editTld.startsWith('.')
                ? editTld
                : `.${editTld}`;
              const candidateFullDomain = `${candidateName}${candidateTld}`;
              const editConflict = isEditing
                ? domains.some(
                    (d) =>
                      d.id !== site.id &&
                      d.fullDomain.toLowerCase() ===
                        candidateFullDomain.toLowerCase()
                  )
                : false;

              return (
                <div
                  key={site.id}
                  className="p-4 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    {isEditing ? (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <div
                            className={`flex items-center rounded-lg border bg-white overflow-hidden ${
                              editConflict
                                ? 'border-red-400'
                                : 'border-blue-600'
                            }`}
                          >
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) =>
                                setEditName(
                                  e.target.value
                                    .toLowerCase()
                                    .replace(/[^a-z0-9-]/g, '')
                                )
                              }
                              className="px-2.5 py-1.5 text-sm font-mono text-slate-950 focus:outline-none w-44"
                            />
                            <select
                              value={
                                TLD_OPTIONS.includes(
                                  editTld as (typeof TLD_OPTIONS)[number]
                                )
                                  ? editTld
                                  : '.com'
                              }
                              onChange={(e) => setEditTld(e.target.value)}
                              className="px-2 py-1.5 text-sm font-mono bg-slate-50 border-l border-slate-200 text-slate-900 focus:outline-none"
                            >
                              {TLD_OPTIONS.map((ext) => (
                                <option key={ext} value={ext}>
                                  {ext}
                                </option>
                              ))}
                            </select>
                          </div>

                          <button
                            type="button"
                            disabled={editConflict}
                            onClick={() => handleSaveRename(site.id)}
                            className={`p-1.5 rounded-lg text-white ${
                              editConflict
                                ? 'bg-slate-300 cursor-not-allowed'
                                : 'bg-blue-600 hover:bg-blue-700 cursor-pointer'
                            }`}
                            aria-label="Save domain name"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(null);
                              setEditError(null);
                            }}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-950 cursor-pointer"
                            aria-label="Cancel rename"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <p
                          className={`text-xs font-medium ${
                            editConflict ? 'text-red-600' : 'text-emerald-700'
                          }`}
                        >
                          {editConflict
                            ? `${candidateFullDomain} is not available — already taken`
                            : `${candidateFullDomain} is available`}
                        </p>
                        {editError && (
                          <p className="text-xs text-red-600">{editError}</p>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenInBuilder(site)}
                          className="text-sm font-semibold font-mono text-slate-950 hover:text-blue-600 transition-colors truncate cursor-pointer text-left"
                        >
                          {site.fullDomain}
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditing(site)}
                          aria-label={`Edit ${site.fullDomain}`}
                          className="p-1 text-slate-400 hover:text-slate-900 rounded transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 tabular-nums">
                      <span className="text-slate-700 font-medium">
                        {site.title}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{site.revisions.length} versions</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Updated{' '}
                        {new Date(site.updatedAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Free custom domain</span>
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenInBuilder(site)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-950 bg-white border border-slate-200 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Edit in Builder
                    </button>

                    <a
                      href={`/s/${encodeURIComponent(site.fullDomain)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Visit</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>

                    <button
                      type="button"
                      onClick={() => handleDownload(site)}
                      aria-label={`Download ${site.fullDomain}`}
                      className="p-1.5 text-slate-500 hover:text-slate-950 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>

                    {isDeleting ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteDomain(site.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2.5 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 text-xs text-slate-600 hover:text-slate-950 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(site.id)}
                        aria-label={`Delete ${site.fullDomain}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
