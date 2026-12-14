import { useEffect, useState } from 'react';
import {
  X,
  ExternalLink,
  Download,
  Check,
  Loader2,
  Github,
  Gamepad2,
  Unlink,
  Globe,
  KeyRound,
  Package,
} from 'lucide-react';
import type { DomainSite, IntegrationsStatus } from '../types';
import { safeReadJson } from '../utils/http';

interface PublishSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeSite: DomainSite | null;
  previewDomain: string;
  status: IntegrationsStatus | null;
  sessionToken: string | null;
  onSessionTokenUpdate: (token: string) => void;
  onRefreshStatus: (overrideToken?: string) => Promise<void>;
  onSiteUpdated: (site: DomainSite) => void;
}

export function PublishSettingsModal({
  isOpen,
  onClose,
  activeSite,
  previewDomain,
  status,
  sessionToken,
  onSessionTokenUpdate,
  onRefreshStatus,
  onSiteUpdated,
}: PublishSettingsModalProps) {
  const [githubTokenInput, setGithubTokenInput] = useState('');
  const [showGithubTokenForm, setShowGithubTokenForm] = useState(false);
  const [itchioKeyInput, setItchioKeyInput] = useState('');
  const [showItchioKeyForm, setShowItchioKeyForm] = useState(false);

  const [repoName, setRepoName] = useState('');
  const [isPrivateRepo, setIsPrivateRepo] = useState(false);
  const [enablePages, setEnablePages] = useState(true);

  const [itchioSlug, setItchioSlug] = useState('');
  const [selectedGameId, setSelectedGameId] = useState<string>('');

  const [uptodownDevName, setUptodownDevName] = useState('');
  const [uptodownOrg, setUptodownOrg] = useState('');
  const [uptodownProfileUrl, setUptodownProfileUrl] = useState('');
  const [showUptodownForm, setShowUptodownForm] = useState(false);
  const [uptodownAppTitle, setUptodownAppTitle] = useState('');
  const [uptodownSlug, setUptodownSlug] = useState('');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [itchioPublishResult, setItchioPublishResult] = useState<{
    itchioUrl: string;
    bundleDownloadUrl: string;
    uploadPageUrl: string;
    butlerTarget: string;
  } | null>(null);
  const [uptodownPublishResult, setUptodownPublishResult] = useState<{
    consoleUrl: string;
    bundleDownloadUrl: string;
    appTitle: string;
    packageSlug: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const defaultSlug = (activeSite?.fullDomain || previewDomain)
      .toLowerCase()
      .replace(/[^a-z0-9.-]/g, '-');
    setRepoName(activeSite?.externalPublish?.githubRepoName || defaultSlug);
    setItchioSlug(
      activeSite?.externalPublish?.itchioSlug ||
        (activeSite?.domainName || previewDomain.split('.')[0] || 'mysite')
    );
    setSelectedGameId(
      activeSite?.externalPublish?.itchioGameId
        ? String(activeSite.externalPublish.itchioGameId)
        : ''
    );
    setUptodownAppTitle(
      activeSite?.externalPublish?.uptodownAppTitle ||
        activeSite?.title ||
        previewDomain
    );
    setUptodownSlug(
      activeSite?.externalPublish?.uptodownPackageSlug ||
        (activeSite?.domainName || previewDomain.split('.')[0] || 'mysite')
    );
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [isOpen, activeSite?.id, previewDomain]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const authHeaders = (extra?: Record<string, string>) => ({
    ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
    ...extra,
  });

  const handleOAuthPopup = async (provider: 'github' | 'itchio') => {
    setBusyAction(`oauth-${provider}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/integrations/${provider}/auth-url`, {
        headers: authHeaders(),
      });
      const data = await safeReadJson<{
        url?: string;
        error?: string;
        callbackUrl?: string;
      }>(res);
      if (!res.ok || !data.url) {
        if (provider === 'github') setShowGithubTokenForm(true);
        if (provider === 'itchio') setShowItchioKeyForm(true);
        throw new Error(data.error || `Unable to start ${provider} OAuth.`);
      }

      const authWindow = window.open(
        data.url,
        `${provider}_oauth_popup`,
        'width=600,height=700'
      );
      if (!authWindow) {
        throw new Error(
          'Popup was blocked by your browser. Please allow popups for this site and try again.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'OAuth connection failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConnectGithubToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!githubTokenInput.trim()) return;
    setBusyAction('github-token');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/integrations/github/token', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ token: githubTokenInput.trim() }),
      });
      const data = await safeReadJson<{
        sessionToken?: string;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to connect GitHub.');
      }
      if (data.sessionToken) {
        onSessionTokenUpdate(data.sessionToken);
        await onRefreshStatus(data.sessionToken);
      } else {
        await onRefreshStatus();
      }
      setGithubTokenInput('');
      setShowGithubTokenForm(false);
      setSuccessMsg('GitHub account connected.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'GitHub connection failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConnectItchioKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itchioKeyInput.trim()) return;
    setBusyAction('itchio-token');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/integrations/itchio/token', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ apiKey: itchioKeyInput.trim() }),
      });
      const data = await safeReadJson<{
        sessionToken?: string;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to connect itch.io.');
      }
      if (data.sessionToken) {
        onSessionTokenUpdate(data.sessionToken);
        await onRefreshStatus(data.sessionToken);
      } else {
        await onRefreshStatus();
      }
      setItchioKeyInput('');
      setShowItchioKeyForm(false);
      setSuccessMsg('itch.io account connected.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'itch.io connection failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnect = async (
    provider: 'github' | 'itchio' | 'uptodown'
  ) => {
    setBusyAction(`disconnect-${provider}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await fetch(`/api/integrations/${provider}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      await onRefreshStatus();
      if (provider === 'itchio') setItchioPublishResult(null);
      if (provider === 'uptodown') setUptodownPublishResult(null);
    } finally {
      setBusyAction(null);
    }
  };

  const handleConnectUptodown = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uptodownDevName.trim()) return;
    setBusyAction('uptodown-connect');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/integrations/uptodown/connect', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          developerName: uptodownDevName.trim(),
          organization: uptodownOrg.trim() || undefined,
          profileUrl: uptodownProfileUrl.trim() || undefined,
        }),
      });
      const data = await safeReadJson<{
        sessionToken?: string;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to connect Uptodown profile.');
      }
      if (data.sessionToken) {
        onSessionTokenUpdate(data.sessionToken);
        await onRefreshStatus(data.sessionToken);
      } else {
        await onRefreshStatus();
      }
      setShowUptodownForm(false);
      setSuccessMsg('Uptodown developer profile connected.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Uptodown connection failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublishGitHub = async () => {
    if (!activeSite) return;
    setBusyAction('publish-github');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/publish/github', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          siteId: activeSite.id,
          repoName,
          isPrivate: isPrivateRepo,
          enablePages,
        }),
      });
      const data = await safeReadJson<{
        domain?: DomainSite;
        error?: string;
      }>(res);
      if (!res.ok || !data.domain) {
        throw new Error(data.error || 'GitHub publish failed.');
      }
      onSiteUpdated(data.domain);
      setSuccessMsg('Published website to GitHub.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'GitHub publish failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublishItchio = async () => {
    if (!activeSite) return;
    setBusyAction('publish-itchio');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/publish/itchio', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          siteId: activeSite.id,
          projectSlug: itchioSlug,
          gameId: selectedGameId ? Number(selectedGameId) : undefined,
        }),
      });
      const data = await safeReadJson<{
        domain?: DomainSite;
        itchio?: {
          itchioUrl: string;
          bundleDownloadUrl: string;
          uploadPageUrl: string;
          butlerTarget: string;
        };
        error?: string;
      }>(res);
      if (!res.ok || !data.domain || !data.itchio) {
        throw new Error(data.error || 'itch.io publish failed.');
      }
      onSiteUpdated(data.domain);
      setItchioPublishResult(data.itchio);
      setSuccessMsg('itch.io HTML5 bundle prepared and linked.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'itch.io publish failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublishUptodown = async () => {
    if (!activeSite) return;
    setBusyAction('publish-uptodown');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/publish/uptodown', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          siteId: activeSite.id,
          appTitle: uptodownAppTitle,
          packageSlug: uptodownSlug,
        }),
      });
      const data = await safeReadJson<{
        domain?: DomainSite;
        uptodown?: {
          consoleUrl: string;
          bundleDownloadUrl: string;
          appTitle: string;
          packageSlug: string;
        };
        error?: string;
      }>(res);
      if (!res.ok || !data.domain || !data.uptodown) {
        throw new Error(data.error || 'Uptodown bundle preparation failed.');
      }
      onSiteUpdated(data.domain);
      setUptodownPublishResult(data.uptodown);
      setSuccessMsg('Uptodown distribution package prepared.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Uptodown publish preparation failed.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublishBoth = async () => {
    if (!activeSite) return;
    setBusyAction('publish-both');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/publish/both', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          siteId: activeSite.id,
          repoName,
          isPrivate: isPrivateRepo,
          enablePages,
          projectSlug: itchioSlug,
          gameId: selectedGameId ? Number(selectedGameId) : undefined,
          uptodownAppTitle,
          uptodownPackageSlug: uptodownSlug,
        }),
      });
      const data = await safeReadJson<{
        domain?: DomainSite;
        itchio?: {
          itchioUrl: string;
          bundleDownloadUrl: string;
          uploadPageUrl: string;
          butlerTarget: string;
        };
        uptodown?: {
          consoleUrl: string;
          bundleDownloadUrl: string;
          appTitle: string;
          packageSlug: string;
        };
        error?: string;
      }>(res);
      if (!res.ok || !data.domain) {
        throw new Error(data.error || 'Failed to publish to connected platforms.');
      }
      onSiteUpdated(data.domain);
      if (data.itchio) setItchioPublishResult(data.itchio);
      if (data.uptodown) setUptodownPublishResult(data.uptodown);
      setSuccessMsg(
        data.uptodown
          ? 'Published to GitHub and prepared itch.io & Uptodown bundles.'
          : 'Published to GitHub and prepared itch.io HTML5 bundle.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to publish to platforms.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const ghConnected = Boolean(status?.github.connected);
  const itchConnected = Boolean(status?.itchio.connected);
  const uptodownConnected = Boolean(status?.uptodown?.connected);
  const canPublishBoth = Boolean(activeSite && ghConnected && itchConnected);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="publish-settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 bg-slate-950/30 backdrop-blur-[1px]"
      />

      {/* Modal Container */}
      <div className="relative z-10 w-full max-w-3xl max-h-[90vh] bg-white border border-slate-200 rounded-2xl shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="publish-settings-title"
              className="text-base font-semibold text-slate-950 font-display"
            >
              Integrations & Publishing Settings
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono">
              {activeSite ? activeSite.fullDomain : previewDomain}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-950 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 leading-relaxed"
            >
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Section 1: Connected Accounts */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-900">
              1. Connect Your Accounts
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {/* GitHub Account Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-slate-950 text-white flex items-center justify-center shrink-0">
                      <Github className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-950">
                        GitHub
                      </div>
                      <div className="text-xs text-slate-500">
                        {ghConnected
                          ? `@${status?.github.username}`
                          : 'Not connected'}
                      </div>
                    </div>
                  </div>

                  {ghConnected && (
                    <button
                      type="button"
                      onClick={() => handleDisconnect('github')}
                      disabled={busyAction === 'disconnect-github'}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600 cursor-pointer"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>Disconnect</span>
                    </button>
                  )}
                </div>

                {ghConnected ? (
                  <div className="pt-1 flex items-center justify-between text-xs">
                    <span className="text-emerald-700 font-medium flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      <span>Ready for Pages deploy</span>
                    </span>
                    {status?.github.profileUrl && (
                      <a
                        href={status.github.profileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline inline-flex items-center gap-1"
                      >
                        <span>Profile</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleOAuthPopup('github')}
                        disabled={busyAction === 'oauth-github'}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-950 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {busyAction === 'oauth-github' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Github className="w-3.5 h-3.5" />
                        )}
                        <span>Connect OAuth</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowGithubTokenForm((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Token</span>
                      </button>
                    </div>

                    {showGithubTokenForm && (
                      <form
                        onSubmit={handleConnectGithubToken}
                        className="space-y-2 pt-1"
                      >
                        <input
                          type="password"
                          value={githubTokenInput}
                          onChange={(e) => setGithubTokenInput(e.target.value)}
                          placeholder="Paste GitHub Personal Access Token"
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <a
                            href="https://github.com/settings/tokens/new?scopes=repo,read:user&description=DomainCraft"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-blue-600 hover:underline"
                          >
                            Create token (repo scope)
                          </a>
                          <button
                            type="submit"
                            disabled={busyAction === 'github-token'}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                          >
                            {busyAction === 'github-token' ? 'Verifying...' : 'Verify'}
                          </button>
                        </div>
                      </form>
                    )}

                    {!status?.oauthConfigured.github && status?.callbackUrls.github && (
                      <p className="text-[11px] text-slate-500 leading-relaxed break-all">
                        OAuth Callback: <span className="font-mono">{status.callbackUrls.github}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* itch.io Account Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-[#FA5C5C] text-white flex items-center justify-center shrink-0">
                      <Gamepad2 className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-950">
                        itch.io
                      </div>
                      <div className="text-xs text-slate-500">
                        {itchConnected
                          ? `${status?.itchio.username}.itch.io`
                          : 'Not connected'}
                      </div>
                    </div>
                  </div>

                  {itchConnected && (
                    <button
                      type="button"
                      onClick={() => handleDisconnect('itchio')}
                      disabled={busyAction === 'disconnect-itchio'}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600 cursor-pointer"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>Disconnect</span>
                    </button>
                  )}
                </div>

                {itchConnected ? (
                  <div className="pt-1 flex items-center justify-between text-xs">
                    <span className="text-emerald-700 font-medium flex items-center gap-1 tabular-nums">
                      <Check className="w-3.5 h-3.5" />
                      <span>{status?.itchio.games.length ?? 0} projects synced</span>
                    </span>
                    {status?.itchio.profileUrl && (
                      <a
                        href={status.itchio.profileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline inline-flex items-center gap-1"
                      >
                        <span>Creator Page</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleOAuthPopup('itchio')}
                        disabled={busyAction === 'oauth-itchio'}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#FA5C5C] hover:bg-[#e54d4d] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {busyAction === 'oauth-itchio' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Gamepad2 className="w-3.5 h-3.5" />
                        )}
                        <span>Connect OAuth</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowItchioKeyForm((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>API Key</span>
                      </button>
                    </div>

                    {showItchioKeyForm && (
                      <form
                        onSubmit={handleConnectItchioKey}
                        className="space-y-2 pt-1"
                      >
                        <input
                          type="password"
                          value={itchioKeyInput}
                          onChange={(e) => setItchioKeyInput(e.target.value)}
                          placeholder="Paste itch.io API Key"
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <a
                            href="https://itch.io/user/settings/api-keys"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-blue-600 hover:underline"
                          >
                            Get itch.io API Key
                          </a>
                          <button
                            type="submit"
                            disabled={busyAction === 'itchio-token'}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                          >
                            {busyAction === 'itchio-token' ? 'Verifying...' : 'Verify'}
                          </button>
                        </div>
                      </form>
                    )}

                    {!status?.oauthConfigured.itchio && status?.callbackUrls.itchio && (
                      <p className="text-[11px] text-slate-500 leading-relaxed break-all">
                        OAuth Callback: <span className="font-mono">{status.callbackUrls.itchio}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Uptodown Developer Account Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-[#00A8E8] text-white flex items-center justify-center shrink-0">
                      <Package className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-950">
                        Uptodown
                      </div>
                      <div className="text-xs text-slate-500 truncate max-w-[130px]">
                        {uptodownConnected
                          ? status?.uptodown?.developerName
                          : 'Not connected'}
                      </div>
                    </div>
                  </div>

                  {uptodownConnected && (
                    <button
                      type="button"
                      onClick={() => handleDisconnect('uptodown')}
                      disabled={busyAction === 'disconnect-uptodown'}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600 cursor-pointer"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>Disconnect</span>
                    </button>
                  )}
                </div>

                {uptodownConnected ? (
                  <div className="pt-1 flex items-center justify-between text-xs">
                    <span className="text-emerald-700 font-medium flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      <span>Console linked</span>
                    </span>
                    <a
                      href={
                        status?.uptodown?.profileUrl ||
                        'https://en.uptodown.com/developers-zone'
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:underline inline-flex items-center gap-1"
                    >
                      <span>Console</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setShowUptodownForm((v) => !v)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#0086BA] hover:bg-[#0073a0] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Package className="w-3.5 h-3.5" />
                        <span>Connect Uptodown</span>
                      </button>
                    </div>

                    {showUptodownForm && (
                      <form
                        onSubmit={handleConnectUptodown}
                        className="space-y-2 pt-1"
                      >
                        <input
                          type="text"
                          value={uptodownDevName}
                          onChange={(e) => setUptodownDevName(e.target.value)}
                          placeholder="Developer / Studio Name"
                          required
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                        />
                        <input
                          type="text"
                          value={uptodownOrg}
                          onChange={(e) => setUptodownOrg(e.target.value)}
                          placeholder="Organization (optional)"
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                        />
                        <input
                          type="url"
                          value={uptodownProfileUrl}
                          onChange={(e) => setUptodownProfileUrl(e.target.value)}
                          placeholder="Console or Profile URL (optional)"
                          className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <a
                            href="https://en.uptodown.com/developers-zone"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-blue-600 hover:underline"
                          >
                            Developers Zone
                          </a>
                          <button
                            type="submit"
                            disabled={busyAction === 'uptodown-connect'}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                          >
                            {busyAction === 'uptodown-connect' ? 'Saving...' : 'Connect'}
                          </button>
                        </div>
                      </form>
                    )}

                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Uptodown Developers Zone also supports GitHub sign-in.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Publish Settings for Active Chat Website */}
          <div className="space-y-4 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-900">
                2. Publish Website to GitHub, itch.io & Uptodown
              </h3>
              {activeSite && (
                <span className="text-xs text-slate-500 font-mono">
                  {activeSite.fullDomain}
                </span>
              )}
            </div>

            {!activeSite ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 leading-relaxed">
                Generate your website in the prompt box first, then return here to push it directly to GitHub Pages and package release bundles for itch.io and Uptodown.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* GitHub Publish Options */}
                  <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="text-xs font-semibold text-slate-900">
                      GitHub Repository & Pages
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs text-slate-600 block">
                        Repository Name
                      </label>
                      <input
                        type="text"
                        value={repoName}
                        onChange={(e) => setRepoName(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={enablePages && !isPrivateRepo}
                          disabled={isPrivateRepo}
                          onChange={(e) => setEnablePages(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                        />
                        <span>Enable GitHub Pages</span>
                      </label>

                      <div className="flex items-center p-0.5 bg-slate-100 rounded-md">
                        <button
                          type="button"
                          onClick={() => setIsPrivateRepo(false)}
                          className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                            !isPrivateRepo
                              ? 'bg-white text-slate-950 shadow-sm'
                              : 'text-slate-500'
                          }`}
                        >
                          Public
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsPrivateRepo(true)}
                          className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                            isPrivateRepo
                              ? 'bg-white text-slate-950 shadow-sm'
                              : 'text-slate-500'
                          }`}
                        >
                          Private
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!ghConnected || busyAction !== null}
                      onClick={handlePublishGitHub}
                      className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg transition-colors ${
                        ghConnected
                          ? 'bg-slate-950 text-white hover:bg-slate-800 cursor-pointer'
                          : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      {busyAction === 'publish-github' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Github className="w-3.5 h-3.5" />
                      )}
                      <span>Publish to GitHub</span>
                    </button>

                    {activeSite.externalPublish?.githubRepoUrl && (
                      <div className="pt-1 space-y-1 text-xs">
                        <a
                          href={activeSite.externalPublish.githubRepoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:underline flex items-center gap-1 truncate"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            Repo: {activeSite.externalPublish.githubRepoUrl}
                          </span>
                        </a>
                        {activeSite.externalPublish.githubPagesUrl && (
                          <a
                            href={activeSite.externalPublish.githubPagesUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-700 hover:underline flex items-center gap-1 truncate"
                          >
                            <Globe className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              Live: {activeSite.externalPublish.githubPagesUrl}
                            </span>
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  {/* itch.io Publish Options */}
                  <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="text-xs font-semibold text-slate-900">
                      itch.io HTML5 Project
                    </div>

                    {status?.itchio.games && status.itchio.games.length > 0 && (
                      <div className="space-y-1.5">
                        <label className="text-xs text-slate-600 block">
                          Existing Project (Optional)
                        </label>
                        <select
                          value={selectedGameId}
                          onChange={(e) => setSelectedGameId(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                        >
                          <option value="">Create / Link New Project</option>
                          {status.itchio.games.map((g) => (
                            <option key={g.id} value={String(g.id)}>
                              {g.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label className="text-xs text-slate-600 block">
                        Project Slug
                      </label>
                      <input
                        type="text"
                        value={itchioSlug}
                        onChange={(e) => setItchioSlug(e.target.value)}
                        placeholder="my-web-project"
                        className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={!itchConnected || busyAction !== null}
                      onClick={handlePublishItchio}
                      className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg transition-colors ${
                        itchConnected
                          ? 'bg-[#FA5C5C] text-white hover:bg-[#e54d4d] cursor-pointer'
                          : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      {busyAction === 'publish-itchio' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Gamepad2 className="w-3.5 h-3.5" />
                      )}
                      <span>Publish to itch.io</span>
                    </button>

                    {(itchioPublishResult || activeSite.externalPublish?.itchioUrl) && (
                      <div className="pt-1 space-y-1.5 text-xs">
                        <a
                          href={`/api/sites/${encodeURIComponent(activeSite.id)}/itchio-bundle.zip`}
                          className="inline-flex items-center gap-1.5 text-blue-700 font-medium hover:underline"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download HTML5 Bundle (.zip)</span>
                        </a>
                        <div className="flex flex-wrap items-center gap-3">
                          <a
                            href={
                              itchioPublishResult?.uploadPageUrl ||
                              'https://itch.io/game/new'
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-700 hover:text-slate-950 inline-flex items-center gap-1 underline"
                          >
                            <span>Upload on itch.io</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                          {activeSite.externalPublish?.itchioUrl && (
                            <a
                              href={activeSite.externalPublish.itchioUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-slate-600 hover:text-slate-950 inline-flex items-center gap-1 truncate"
                            >
                              <span>Project Page</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Uptodown Release Package Options */}
                  <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="text-xs font-semibold text-slate-900">
                      Uptodown Distribution
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs text-slate-600 block">
                        App Title
                      </label>
                      <input
                        type="text"
                        value={uptodownAppTitle}
                        onChange={(e) => setUptodownAppTitle(e.target.value)}
                        placeholder="My Web App"
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs text-slate-600 block">
                        Package Slug
                      </label>
                      <input
                        type="text"
                        value={uptodownSlug}
                        onChange={(e) => setUptodownSlug(e.target.value)}
                        placeholder="my-app"
                        className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={!uptodownConnected || busyAction !== null}
                      onClick={handlePublishUptodown}
                      className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg transition-colors ${
                        uptodownConnected
                          ? 'bg-[#0086BA] text-white hover:bg-[#0073a0] cursor-pointer'
                          : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      {busyAction === 'publish-uptodown' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Package className="w-3.5 h-3.5" />
                      )}
                      <span>Prepare Uptodown</span>
                    </button>

                    {(uptodownPublishResult ||
                      activeSite.externalPublish?.uptodownConsoleUrl) && (
                      <div className="pt-1 space-y-1.5 text-xs">
                        <a
                          href={`/api/sites/${encodeURIComponent(activeSite.id)}/uptodown-bundle.zip`}
                          className="inline-flex items-center gap-1.5 text-blue-700 font-medium hover:underline"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download Uptodown Bundle (.zip)</span>
                        </a>
                        <div>
                          <a
                            href="https://en.uptodown.com/developers-zone"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-700 hover:text-slate-950 inline-flex items-center gap-1 underline"
                          >
                            <span>Open Developers Console</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Publish to Connected Platforms CTA */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-950">
                      {uptodownConnected
                        ? 'Publish to GitHub, itch.io & Uptodown'
                        : 'Publish to Both Platforms'}
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Deploy live to GitHub Pages and package distribution bundles for itch.io{uptodownConnected ? ' and Uptodown' : ''} together.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={!canPublishBoth || busyAction !== null}
                    onClick={handlePublishBoth}
                    className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                      canPublishBoth
                        ? 'bg-blue-600 text-white hover:bg-blue-700 cursor-pointer'
                        : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    {busyAction === 'publish-both' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Globe className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {uptodownConnected ? 'Publish All' : 'Publish to Both'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
