import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { TopBar, type WorkspaceTab } from './components/TopBar';
import { DomainInputBar } from './components/DomainInputBar';
import { PromptComposer } from './components/PromptComposer';
import { SitePreviewPane } from './components/SitePreviewPane';
import { DomainsManager } from './components/DomainsManager';
import { NavigationDrawer } from './components/NavigationDrawer';
import { PublishSettingsModal } from './components/PublishSettingsModal';
import type {
  DomainSite,
  GeminiModelId,
  GeminiThinkingDepth,
  IntegrationsStatus,
  StarterPreset,
  UploadedAttachment,
} from './types';

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error(`Unable to read ${file.name}`));
      }
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('builder');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [integrationsStatus, setIntegrationsStatus] =
    useState<IntegrationsStatus | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [domains, setDomains] = useState<DomainSite[]>([]);
  const [activeSiteId, setActiveSiteId] = useState<string | null>(null);

  const [domainName, setDomainName] = useState('luminastudio');
  const [tld, setTld] = useState('.ai');
  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [geminiModel, setGeminiModel] =
    useState<GeminiModelId>('gemini-4-hydrogen');
  const [thinkingDepth, setThinkingDepth] =
    useState<GeminiThinkingDepth>('HIGH');
  const [enableSiteGeminiAi, setEnableSiteGeminiAi] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSafetyBlock, setIsSafetyBlock] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  const activeSite = domains.find((d) => d.id === activeSiteId) ?? null;

  const cleanDomainName =
    domainName
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'mysite';
  const cleanTld = tld.startsWith('.') ? tld : `.${tld}`;
  const previewDomain = `${cleanDomainName}${cleanTld}`;
  const domainConflict =
    domains.find(
      (d) =>
        d.fullDomain.toLowerCase() === previewDomain.toLowerCase() &&
        d.id !== activeSiteId
    ) ?? null;

  const refreshIntegrationsStatus = async (overrideToken?: string) => {
    try {
      const tokenToUse = overrideToken ?? sessionToken;
      const res = await fetch('/api/integrations/status', {
        headers: tokenToUse
          ? { Authorization: `Bearer ${tokenToUse}` }
          : undefined,
      });
      if (res.ok) {
        const data = (await res.json()) as IntegrationsStatus;
        setIntegrationsStatus(data);
      }
    } catch {
      // Ignore transient status fetch errors
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetch('/api/domains')
      .then((res) => res.json())
      .then((data: { domains?: DomainSite[] }) => {
        if (!cancelled && Array.isArray(data.domains)) {
          setDomains(data.domains);
        }
      })
      .catch(() => {
        // Keep empty list if initial load fails
      });
    refreshIntegrationsStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      const origin = event.origin;
      if (!origin.endsWith('.run.app') && !origin.includes('localhost')) {
        return;
      }
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        const claimCode = event.data?.claimCode as string | undefined;
        if (claimCode) {
          try {
            const claimRes = await fetch('/api/integrations/claim', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ claimCode }),
            });
            const claimData = (await claimRes.json()) as {
              sessionToken?: string;
            };
            if (claimRes.ok && claimData.sessionToken) {
              setSessionToken(claimData.sessionToken);
              await refreshIntegrationsStatus(claimData.sessionToken);
              return;
            }
          } catch {
            // Fallback to cookie-based status refresh
          }
        }
        await refreshIntegrationsStatus();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const handleAddAttachments = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;

    setIsUploading(true);
    setErrorMsg(null);

    try {
      const uploaded: UploadedAttachment[] = [];
      for (const file of list) {
        if (file.size > 35 * 1024 * 1024) {
          throw new Error(`"${file.name}" exceeds the 35MB upload limit.`);
        }
        const dataBase64 = await readFileAsBase64(file);
        const res = await fetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            size: file.size,
            dataBase64,
          }),
        });
        const payload = (await res.json()) as {
          attachment?: UploadedAttachment;
          error?: string;
        };
        if (!res.ok || !payload.attachment) {
          throw new Error(payload.error || `Failed to upload ${file.name}`);
        }
        uploaded.push(payload.attachment);
      }
      setAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const handleGenerate = async () => {
    if (isGenerating || isUploading) return;
    if (!prompt.trim() && attachments.length === 0) return;

    if (domainConflict) {
      setIsSafetyBlock(false);
      setErrorMsg(
        `${previewDomain} is not available — it is already used by "${domainConflict.title}". Pick another domain or click "Open existing".`
      );
      return;
    }

    setIsGenerating(true);
    setErrorMsg(null);
    setIsSafetyBlock(false);
    setRenameError(null);

    try {
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteId: activeSite?.id,
          prompt: prompt.trim(),
          domainName: cleanDomainName,
          tld: cleanTld,
          currentHtml: activeSite?.html,
          attachments,
          geminiModel,
          thinkingDepth,
          enableSiteGeminiAi,
        }),
      });

      const data = (await res.json()) as {
        domain?: DomainSite;
        error?: string;
        blocked?: boolean;
      };

      if (!res.ok || !data.domain) {
        if (data.blocked || res.status === 403) {
          setIsSafetyBlock(true);
        }
        throw new Error(data.error || 'Failed to generate website.');
      }

      const saved = data.domain;
      setDomains((prev) => {
        const exists = prev.some((d) => d.id === saved.id);
        if (exists) {
          return prev.map((d) => (d.id === saved.id ? saved : d));
        }
        return [saved, ...prev];
      });
      setActiveSiteId(saved.id);
      setDomainName(saved.domainName);
      setTld(saved.tld);
      setPrompt('');
      setAttachments([]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to build website.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleApplyDomainRename = async () => {
    if (!activeSite) return;
    setIsRenaming(true);
    setRenameError(null);
    try {
      await handleRenameDomain(activeSite.id, cleanDomainName, cleanTld);
    } catch (err) {
      setRenameError(
        err instanceof Error ? err.message : 'Unable to update domain.'
      );
    } finally {
      setIsRenaming(false);
    }
  };

  const handleRenameDomain = async (
    id: string,
    nextName: string,
    nextTld: string
  ) => {
    const res = await fetch(`/api/domains/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domainName: nextName, tld: nextTld }),
    });
    const data = (await res.json()) as { domain?: DomainSite; error?: string };
    if (!res.ok || !data.domain) {
      throw new Error(data.error || 'Failed to rename domain.');
    }
    const updated = data.domain;
    setDomains((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    if (activeSiteId === updated.id) {
      setDomainName(updated.domainName);
      setTld(updated.tld);
    }
  };

  const handleDeleteDomain = async (id: string) => {
    const res = await fetch(`/api/domains/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return;
    setDomains((prev) => prev.filter((d) => d.id !== id));
    if (activeSiteId === id) {
      setActiveSiteId(null);
    }
  };

  const handleCreateNewSite = () => {
    setActiveSiteId(null);
    let candidateName = domains.length === 0 ? 'luminastudio' : `project-${domains.length + 1}`;
    let counter = domains.length + 1;
    while (
      domains.some((d) => d.fullDomain.toLowerCase() === `${candidateName}.ai`)
    ) {
      counter += 1;
      candidateName = `project-${counter}`;
    }
    setDomainName(candidateName);
    setTld('.ai');
    setPrompt('');
    setAttachments([]);
    setErrorMsg(null);
    setIsSafetyBlock(false);
    setRenameError(null);
    setActiveTab('builder');
  };

  const handleOpenInBuilder = (site: DomainSite) => {
    setActiveSiteId(site.id);
    setDomainName(site.domainName);
    setTld(site.tld);
    setPrompt('');
    setAttachments([]);
    setErrorMsg(null);
    setRenameError(null);
    setActiveTab('builder');
  };

  const handleSelectStarter = (preset: StarterPreset) => {
    setActiveSiteId(null);
    setDomainName(preset.domainName);
    setTld(preset.tld);
    setPrompt(preset.prompt);
    setErrorMsg(null);
  };

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#FAFAFA] text-[#111827] lg:overflow-hidden">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        domainCount={domains.length}
        activeLiveDomain={activeSite?.fullDomain ?? null}
        onCreateNewSite={handleCreateNewSite}
        isDrawerOpen={isDrawerOpen}
        onToggleDrawer={() => setIsDrawerOpen((prev) => !prev)}
      />

      <NavigationDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        domains={domains}
        activeSiteId={activeSiteId}
        onSelectSite={handleOpenInBuilder}
        onCreateNewSite={handleCreateNewSite}
        onOpenAllDomains={() => setActiveTab('domains')}
      />

      {activeTab === 'domains' ? (
        <DomainsManager
          domains={domains}
          onOpenInBuilder={handleOpenInBuilder}
          onRenameDomain={handleRenameDomain}
          onDeleteDomain={handleDeleteDomain}
          onCreateNew={handleCreateNewSite}
        />
      ) : (
        <main className="flex-1 min-h-0 flex flex-col lg:flex-row gap-4 p-4 lg:p-5 overflow-y-auto lg:overflow-hidden">
          {/* Left Builder Column */}
          <aside
            aria-label="Website prompt and domain studio"
            className="w-full lg:w-[420px] xl:w-[440px] shrink-0 flex flex-col gap-4 min-h-0"
          >
            {/* Domain Picker Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shrink-0">
              <DomainInputBar
                domainName={domainName}
                tld={tld}
                onDomainNameChange={setDomainName}
                onTldChange={setTld}
                existingDomains={domains}
                activeSiteId={activeSiteId}
                savedFullDomain={activeSite?.fullDomain ?? null}
                onApplyDomainRename={handleApplyDomainRename}
                onOpenExistingSite={handleOpenInBuilder}
                isRenaming={isRenaming}
                renameError={renameError}
              />
            </div>

            {/* Revision / Site Structure History */}
            <div className="flex-1 min-h-[180px] rounded-xl border border-slate-200 bg-white flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                <h2 className="text-xs font-semibold text-slate-900">
                  {activeSite ? activeSite.title : 'Site Blueprint'}
                </h2>
                {activeSite && (
                  <span className="text-xs text-slate-500 tabular-nums">
                    {activeSite.revisions.length}{' '}
                    {activeSite.revisions.length === 1 ? 'version' : 'versions'}
                  </span>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {activeSite ? (
                  <>
                    {activeSite.revisions.map((rev, index) => (
                      <div key={rev.id} className="space-y-1.5">
                        <div className="text-xs text-slate-500 flex items-center gap-1.5 tabular-nums">
                          <span className="font-medium text-slate-800">
                            v{index + 1}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {new Date(rev.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="text-sm text-slate-900 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                          {rev.prompt}
                        </p>
                        {rev.attachmentNames.length > 0 && (
                          <p className="text-xs text-slate-500">
                            Attached: {rev.attachmentNames.join(', ')}
                          </p>
                        )}
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {rev.summary}
                        </p>
                      </div>
                    ))}

                    {activeSite.sections.length > 0 && (
                      <div className="pt-3 border-t border-slate-100">
                        <div className="text-xs font-medium text-slate-700 mb-1.5">
                          Generated Sections
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {activeSite.sections.join(' · ')}
                        </p>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
                    <p className="text-sm font-medium text-slate-900">
                      Create any website in seconds
                    </p>
                    <p>
                      1. Enter a free custom domain above and pick an extension like{' '}
                      <span className="font-mono text-slate-900">.com</span>,{' '}
                      <span className="font-mono text-slate-900">.org</span>, or{' '}
                      <span className="font-mono text-slate-900">.ai</span>.
                    </p>
                    <p>
                      2. Click the <span className="font-semibold text-slate-900">+</span>{' '}
                      button below to attach photos, videos, or brand files. Attached photos and videos are embedded directly into your live site.
                    </p>
                    <p>
                      3. Describe your site and click{' '}
                      <span className="font-medium text-slate-900">Build Website</span>.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className={`rounded-xl border px-3.5 py-2.5 text-xs shrink-0 ${
                  isSafetyBlock
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {isSafetyBlock ? (
                  <div className="flex items-start gap-2">
                    <ShieldAlert
                      className="w-4 h-4 text-amber-700 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="space-y-0.5">
                      <div className="font-semibold text-amber-950">
                        Account Safety Protection Triggered
                      </div>
                      <p className="leading-relaxed">{errorMsg}</p>
                    </div>
                  </div>
                ) : (
                  errorMsg
                )}
              </div>
            )}

            {/* Multimodal Prompt Box */}
            <div className="shrink-0">
              <PromptComposer
                prompt={prompt}
                onPromptChange={setPrompt}
                attachments={attachments}
                onAddAttachments={handleAddAttachments}
                onRemoveAttachment={handleRemoveAttachment}
                onSubmit={handleGenerate}
                isGenerating={isGenerating}
                isUploading={isUploading}
                hasExistingSite={Boolean(activeSite)}
                currentHtml={activeSite?.html}
                fullDomain={previewDomain}
                onOpenSettings={() => setIsSettingsOpen(true)}
                connectedAccountsCount={
                  (integrationsStatus?.github.connected ? 1 : 0) +
                  (integrationsStatus?.itchio.connected ? 1 : 0) +
                  (integrationsStatus?.uptodown?.connected ? 1 : 0)
                }
                geminiModel={geminiModel}
                onGeminiModelChange={setGeminiModel}
                thinkingDepth={thinkingDepth}
                onThinkingDepthChange={setThinkingDepth}
                enableSiteGeminiAi={enableSiteGeminiAi}
                onEnableSiteGeminiAiChange={setEnableSiteGeminiAi}
              />
            </div>
          </aside>

          {/* Right Live Preview Column */}
          <SitePreviewPane
            activeSite={activeSite}
            previewDomain={previewDomain}
            isGenerating={isGenerating}
            onSelectStarter={handleSelectStarter}
          />
        </main>
      )}

      <PublishSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        activeSite={activeSite}
        previewDomain={previewDomain}
        status={integrationsStatus}
        sessionToken={sessionToken}
        onSessionTokenUpdate={(tok) => setSessionToken(tok)}
        onRefreshStatus={refreshIntegrationsStatus}
        onSiteUpdated={(updatedSite) => {
          setDomains((prev) =>
            prev.map((d) => (d.id === updatedSite.id ? updatedSite : d))
          );
        }}
      />
    </div>
  );
}
