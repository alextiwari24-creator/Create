import { useEffect, useMemo, useState } from 'react';
import {
  Monitor,
  Smartphone,
  Code2,
  Eye,
  Download,
  Copy,
  Check,
  ExternalLink,
  Globe,
  ArrowRight,
  Loader2,
  Server,
  RotateCw,
} from 'lucide-react';
import type { DomainSite, StarterPreset } from '../types';
import { STARTER_PRESETS } from '../data/starters';
import { SiteServerPanel } from './SiteServerPanel';
import { formatSubdomain } from '../utils/domain';
import { buildPreviewSrcDoc } from '../utils/previewHtml';

interface SitePreviewPaneProps {
  activeSite: DomainSite | null;
  previewDomain: string;
  isGenerating: boolean;
  buildStage?: string;
  buildStartedAt?: string | null;
  onSelectStarter: (preset: StarterPreset) => void;
}

export function SitePreviewPane({
  activeSite,
  previewDomain,
  isGenerating,
  buildStage,
  buildStartedAt,
  onSelectStarter,
}: SitePreviewPaneProps) {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [viewMode, setViewMode] = useState<'preview' | 'code' | 'server'>('preview');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!isGenerating) {
      setElapsedMs(0);
      return;
    }
    const parsedStart = buildStartedAt ? Date.parse(buildStartedAt) : NaN;
    const start = Number.isFinite(parsedStart) ? parsedStart : Date.now();
    setElapsedMs(Math.max(0, Date.now() - start));
    const interval = setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - start));
    }, 100);
    return () => clearInterval(interval);
  }, [isGenerating, buildStartedAt]);

  const displayDomain = activeSite ? activeSite.fullDomain : previewDomain;
  const livePath = activeSite
    ? `/s/${encodeURIComponent(activeSite.fullDomain)}`
    : null;

  const previewHtml = useMemo(
    () => (activeSite ? buildPreviewSrcDoc(activeSite.html) : ''),
    [activeSite?.html]
  );

  const handleCopyUrl = async () => {
    const fullUrl = livePath
      ? `${window.location.origin}${livePath}`
      : `https://${displayDomain}`;
    await navigator.clipboard.writeText(fullUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  const handleCopyCode = async () => {
    if (!activeSite) return;
    await navigator.clipboard.writeText(activeSite.html);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleDownloadHtml = () => {
    if (!activeSite) return;
    const blob = new Blob([activeSite.html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeSite.fullDomain}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <section
      aria-label="Website preview"
      className="flex-1 min-w-0 flex flex-col bg-slate-100/70 border border-slate-200 rounded-xl overflow-hidden"
    >
      {/* Browser Address & Controls Bar */}
      <div className="h-12 border-b border-slate-200 bg-white px-3.5 flex items-center justify-between gap-3 shrink-0">
        {/* Address Bar */}
        <div className="flex items-center gap-2 min-w-0 flex-1 max-w-md bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
          <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
          <span className="text-xs font-mono text-slate-800 truncate tabular-nums">
            https://{displayDomain}
          </span>
          <button
            type="button"
            onClick={handleCopyUrl}
            aria-label="Copy site URL"
            className="ml-auto p-1 text-slate-400 hover:text-slate-900 rounded transition-colors shrink-0 cursor-pointer"
          >
            {copiedUrl ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {/* Viewport & Mode Segmented Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {activeSite && (
            <>
              <div className="hidden sm:flex items-center p-0.5 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setViewport('desktop')}
                  aria-label="Desktop viewport"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    viewport === 'desktop'
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewport('mobile')}
                  aria-label="Mobile viewport"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    viewport === 'mobile'
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setPreviewKey((k) => k + 1)}
                aria-label="Reload preview"
                title="Reload app preview"
                className="p-1.5 text-slate-500 hover:text-slate-950 bg-white border border-slate-200 hover:border-slate-300 rounded-lg transition-colors cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>

              <div className="flex items-center p-0.5 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    viewMode === 'preview'
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('code')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    viewMode === 'code'
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Code</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('server')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    viewMode === 'server'
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <Server className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Server</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleDownloadHtml}
                aria-label="Download HTML"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-950 bg-white border border-slate-200 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Export</span>
              </button>

              {livePath && (
                <a
                  href={livePath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Visit</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
            </>
          )}
        </div>
      </div>

      {/* Main Preview Body */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        {isGenerating && (
          <div className="absolute inset-0 z-20 bg-white/90 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center">
            <div className="w-11 h-11 rounded-xl border border-slate-200 bg-white flex items-center justify-center mb-4 shadow-sm">
              <Loader2 className="w-5 h-5 text-blue-600 animate-spin" />
            </div>
            <h3 className="text-base font-semibold text-slate-950 font-display">
              Building {displayDomain}
            </h3>
            <p className="text-sm text-slate-600 mt-1 max-w-sm tabular-nums">
              {buildStage || 'Generating layout, interactive features, and media'}{' '}
              <span className="font-mono text-slate-800">
                ({(elapsedMs / 1000).toFixed(1)}s)
              </span>
            </p>
            <p className="text-xs text-slate-500 mt-2 max-w-sm">
              Running directly on the app server — safe to lock screen, close this tab, or shut down your device.
            </p>
          </div>
        )}

        {activeSite ? (
          viewMode === 'preview' ? (
            <div className="flex-1 min-h-0 flex items-stretch justify-center p-0 sm:p-3 overflow-auto">
              <div
                className={`bg-white transition-all duration-200 overflow-hidden ${
                  viewport === 'mobile'
                    ? 'w-[390px] max-w-full rounded-2xl border border-slate-300 shadow-sm my-auto h-[740px] max-h-full'
                    : 'w-full h-full rounded-lg border border-slate-200'
                }`}
              >
                <iframe
                  key={`${activeSite.id}-${previewKey}`}
                  title={`${activeSite.fullDomain} live preview`}
                  srcDoc={previewHtml}
                  sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
                  className="w-full h-full border-0 bg-white"
                />
              </div>
            </div>
          ) : viewMode === 'code' ? (
            <div className="flex-1 min-h-0 flex flex-col bg-slate-950 text-slate-100">
              <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-4">
                <span className="text-xs font-mono text-slate-400">
                  {activeSite.fullDomain}.html · {activeSite.html.length.toLocaleString()} chars
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md transition-colors cursor-pointer"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy HTML</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="flex-1 overflow-auto p-4 text-xs font-mono leading-relaxed text-slate-200 whitespace-pre-wrap break-words">
                <code>{activeSite.html}</code>
              </pre>
            </div>
          ) : (
            <SiteServerPanel site={activeSite} />
          )
        ) : (
          /* Starter Canvas before first generation */
          <div className="flex-1 overflow-y-auto p-6 lg:p-8 flex flex-col justify-center">
            <div className="max-w-3xl mx-auto w-full space-y-6">
              <div className="space-y-2">
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950 font-display text-balance">
                  Describe any site, claim a free domain, and attach your media.
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
                  Enter your site name on the left to claim a free subdomain like{' '}
                  <span className="font-mono text-slate-900">sitename.aistudio.com</span>,{' '}
                  <span className="font-mono text-slate-900">.org</span>, or{' '}
                  <span className="font-mono text-slate-900">.ai</span>, and use{' '}
                  <span className="font-medium text-slate-900">+</span> to upload photos, videos, or documents.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {STARTER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectStarter(preset)}
                    className="group text-left rounded-xl border border-slate-200 bg-white overflow-hidden hover:border-slate-300 transition-colors cursor-pointer flex flex-col"
                  >
                    <div className="aspect-video w-full bg-slate-100 overflow-hidden relative">
                      <img
                        src={preset.imageUrl}
                        alt={preset.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                      />
                    </div>
                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <div className="text-xs text-slate-500 font-mono">
                          {formatSubdomain(preset.domainName, preset.tld)} · {preset.category}
                        </div>
                        <h3 className="text-sm font-semibold text-slate-950 mt-1">
                          {preset.title}
                        </h3>
                        <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                          {preset.description}
                        </p>
                      </div>

                      <div className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 group-hover:text-blue-700">
                        <span>Load preset</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
