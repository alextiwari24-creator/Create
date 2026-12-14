import { useCallback, useEffect, useState } from 'react';
import {
  RefreshCw,
  Copy,
  Check,
  Trash2,
  Download,
  Send,
  Database,
  Inbox,
  Server,
} from 'lucide-react';
import type { DomainSite, SiteServerState } from '../types';
import { safeReadJson } from '../utils/http';

interface SiteServerPanelProps {
  site: DomainSite;
}

export function SiteServerPanel({ site }: SiteServerPanelProps) {
  const [serverState, setServerState] = useState<SiteServerState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [testingSubmit, setTestingSubmit] = useState(false);

  const loadServerState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/domains/${encodeURIComponent(site.id)}/server`);
      const data = await safeReadJson<SiteServerState & { error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load server state.');
      }
      setServerState(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load server info.');
    } finally {
      setLoading(false);
    }
  }, [site.id]);

  useEffect(() => {
    loadServerState();
  }, [loadServerState]);

  const handleCopy = async (pathStr: string) => {
    const full = `${window.location.origin}${pathStr}`;
    await navigator.clipboard.writeText(full);
    setCopiedPath(pathStr);
    setTimeout(() => setCopiedPath(null), 1600);
  };

  const handleDeleteSubmission = async (subId: string) => {
    await fetch(
      `/api/domains/${encodeURIComponent(site.id)}/submissions/${encodeURIComponent(subId)}`,
      { method: 'DELETE' }
    );
    await loadServerState();
  };

  const handleDeleteCollectionItem = async (collection: string, itemId: string) => {
    await fetch(
      `/api/domains/${encodeURIComponent(site.id)}/collections/${encodeURIComponent(collection)}/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' }
    );
    await loadServerState();
  };

  const handleClearCollection = async (collection: string) => {
    await fetch(
      `/api/domains/${encodeURIComponent(site.id)}/collections/${encodeURIComponent(collection)}`,
      { method: 'DELETE' }
    );
    await loadServerState();
  };

  const handleTestSubmission = async () => {
    setTestingSubmit(true);
    try {
      await fetch(`/s/${encodeURIComponent(site.fullDomain)}/api/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formName: 'server-test',
          sender: 'DomainCraft Check',
          message: `Verified backend endpoint for ${site.fullDomain}`,
        }),
      });
      await loadServerState();
    } finally {
      setTestingSubmit(false);
    }
  };

  const handleExportCsv = () => {
    if (!serverState || serverState.submissions.length === 0) return;
    const allKeys = Array.from(
      new Set(
        serverState.submissions.flatMap((s) => Object.keys(s.fields || {}))
      )
    );
    const headers = ['id', 'formName', 'createdAt', ...allKeys];
    const escapeCell = (val: string) =>
      `"${String(val ?? '').replace(/"/g, '""')}"`;

    const rows = serverState.submissions.map((sub) => [
      escapeCell(sub.id),
      escapeCell(sub.formName),
      escapeCell(sub.createdAt),
      ...allKeys.map((k) => escapeCell(sub.fields?.[k] || '')),
    ]);

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${site.fullDomain}-submissions.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const endpoints = [
    {
      label: 'Live Website Host',
      method: 'GET',
      path: `/s/${site.fullDomain}`,
    },
    {
      label: 'Form & Lead Capture',
      method: 'POST',
      path: `/s/${site.fullDomain}/api/submit`,
    },
    {
      label: 'App Database Collection',
      method: 'GET / POST',
      path: `/s/${site.fullDomain}/api/data/items`,
    },
    {
      label: 'Gemini AI Endpoint',
      method: 'POST',
      path: `/s/${site.fullDomain}/api/ai`,
    },
    {
      label: 'Web App Manifest',
      method: 'GET',
      path: `/s/${site.fullDomain}/manifest.webmanifest`,
    },
  ];

  const collectionEntries = serverState
    ? Object.entries(serverState.collections)
    : [];

  return (
    <div className="flex-1 overflow-y-auto p-5 lg:p-6 bg-[#FAFAFA]">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-950 font-display flex items-center gap-2">
              <Server className="w-4 h-4 text-blue-600" aria-hidden="true" />
              <span>Managed Server for {site.fullDomain}</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Automatic hosting, form submission storage, and REST JSON collections handled by your server.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleTestSubmission}
              disabled={testingSubmit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{testingSubmit ? 'Sending...' : 'Test Form API'}</span>
            </button>

            <button
              type="button"
              onClick={loadServerState}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700"
          >
            {error}
          </div>
        )}

        {/* Metrics Summary Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Live Page Visits</div>
            <div className="text-xl font-semibold text-slate-950 mt-1 font-mono tabular-nums">
              {serverState?.hitCount ?? site.hitCount ?? 0}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Form Submissions</div>
            <div className="text-xl font-semibold text-slate-950 mt-1 font-mono tabular-nums">
              {serverState?.submissions.length ?? 0}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Data Collections</div>
            <div className="text-xl font-semibold text-slate-950 mt-1 font-mono tabular-nums">
              {collectionEntries.length}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Last Visit</div>
            <div className="text-sm font-medium text-slate-900 mt-1.5 tabular-nums truncate">
              {serverState?.lastVisitedAt
                ? new Date(serverState.lastVisitedAt).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'No visits yet'}
            </div>
          </div>
        </div>

        {/* Active Server Endpoints */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200">
            <h3 className="text-xs font-semibold text-slate-900">
              Active Server Routes
            </h3>
          </div>
          <div className="divide-y divide-slate-200">
            {endpoints.map((ep) => (
              <div
                key={ep.path}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900">
                    {ep.label}{' '}
                    <span className="text-slate-400 font-mono font-normal">
                      · {ep.method}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-600 truncate mt-0.5">
                    {ep.path}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(ep.path)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg self-start sm:self-auto shrink-0 cursor-pointer"
                >
                  {copiedPath === ep.path ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy URL</span>
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Form Submissions */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Inbox className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <h3 className="text-xs font-semibold text-slate-900">
                Form Submissions & Leads
              </h3>
            </div>

            {serverState && serverState.submissions.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download CSV</span>
              </button>
            )}
          </div>

          {!serverState || serverState.submissions.length === 0 ? (
            <div className="p-6 text-center space-y-1.5">
              <p className="text-sm font-medium text-slate-900">
                No form submissions yet
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Forms on {site.fullDomain} automatically send submissions to{' '}
                <span className="font-mono">/s/{site.fullDomain}/api/submit</span>{' '}
                and appear here in real time.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {serverState.submissions.map((sub) => (
                <div
                  key={sub.id}
                  className="p-4 flex items-start justify-between gap-4 hover:bg-slate-50/70"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="text-xs text-slate-500 flex items-center gap-2 tabular-nums">
                      <span className="font-semibold text-slate-900">
                        {sub.formName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {new Date(sub.createdAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs">
                      {Object.entries(sub.fields).map(([key, val]) => (
                        <div key={key} className="truncate">
                          <span className="text-slate-500">{key}: </span>
                          <span className="text-slate-900 font-medium">{val}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDeleteSubmission(sub.id)}
                    aria-label="Delete submission"
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* App Database Collections */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
            <Database className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-slate-900">
              Server Database Collections
            </h3>
          </div>

          {collectionEntries.length === 0 ? (
            <div className="p-6 text-center space-y-1.5">
              <p className="text-sm font-medium text-slate-900">
                No database records stored yet
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Interactive apps on {site.fullDomain} can store and query records using{' '}
                <span className="font-mono">/s/{site.fullDomain}/api/data/&lt;collection&gt;</span>.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {collectionEntries.map(([colName, items]) => (
                <div key={colName} className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-xs font-mono font-semibold text-slate-950">
                      {colName}{' '}
                      <span className="font-sans font-normal text-slate-500 tabular-nums">
                        · {items.length} records
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleClearCollection(colName)}
                      className="text-xs text-red-600 hover:underline cursor-pointer"
                    >
                      Clear Collection
                    </button>
                  </div>

                  <div className="space-y-2">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex items-start justify-between gap-3"
                      >
                        <pre className="text-[11px] font-mono text-slate-800 whitespace-pre-wrap break-all flex-1">
                          {JSON.stringify(item.data, null, 2)}
                        </pre>
                        <button
                          type="button"
                          onClick={() =>
                            handleDeleteCollectionItem(colName, item.id)
                          }
                          aria-label="Delete record"
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
