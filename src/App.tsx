import { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldAlert, Sparkles, RotateCw, X, Cloud, Check } from 'lucide-react';
import { TopBar, type WorkspaceTab } from './components/TopBar';
import { DomainInputBar } from './components/DomainInputBar';
import { PromptComposer } from './components/PromptComposer';
import { SitePreviewPane } from './components/SitePreviewPane';
import { DomainsManager } from './components/DomainsManager';
import { NavigationDrawer } from './components/NavigationDrawer';
import { PublishSettingsModal } from './components/PublishSettingsModal';
import { useAuth } from './contexts/AuthContext';
import type {
  BuildJob,
  DomainSite,
  GeminiModelId,
  GeminiThinkingDepth,
  IntegrationsStatus,
  SiteRevision,
  StarterPreset,
  UploadedAttachment,
} from './types';
import {
  formatSubdomain,
  sanitizeDomainLabel,
  sanitizeDomainTld,
} from './utils/domain';
import { safeReadJson } from './utils/http';

const SEEN_JOBS_STORAGE_KEY = 'dc_seen_completed_job_ids';

function readSeenJobIds(): string[] {
  try {
    const raw = window.localStorage.getItem(SEEN_JOBS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function markJobSeen(jobId: string): void {
  try {
    const existing = readSeenJobIds();
    if (existing.includes(jobId)) return;
    const next = [jobId, ...existing].slice(0, 40);
    window.localStorage.setItem(SEEN_JOBS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues
  }
}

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
  const {
    user,
    authError,
    cloudSites,
    isCloudSyncing,
    signInWithGoogle,
    clearAuthError,
    syncSiteToAccount,
    removeSiteFromAccount,
  } = useAuth();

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
    useState<GeminiThinkingDepth>('LOW');
  const [enableSiteGeminiAi, setEnableSiteGeminiAi] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeJob, setActiveJob] = useState<BuildJob | null>(null);
  const [failedJobId, setFailedJobId] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSafetyBlock, setIsSafetyBlock] = useState(false);
  const [retryableError, setRetryableError] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);

  const pollTimeoutRef = useRef<number | null>(null);
  const pollingJobIdRef = useRef<string | null>(null);
  const backfilledUidRef = useRef<string | null>(null);
  const serverDomainIdsRef = useRef<Set<string>>(new Set());

  const activeSite = domains.find((d) => d.id === activeSiteId) ?? null;

  const cleanDomainName = sanitizeDomainLabel(domainName);
  const cleanTld = sanitizeDomainTld(tld);
  const previewDomain = formatSubdomain(cleanDomainName, cleanTld);
  const domainConflict =
    domains.find(
      (d) =>
        d.fullDomain.toLowerCase() === previewDomain.toLowerCase() &&
        d.id !== activeSiteId
    ) ?? null;

  const stopPolling = useCallback(() => {
    if (pollTimeoutRef.current !== null) {
      window.clearTimeout(pollTimeoutRef.current);
      pollTimeoutRef.current = null;
    }
    pollingJobIdRef.current = null;
  }, []);

  const applyCompletedJob = useCallback(
    (job: BuildJob, saved?: DomainSite) => {
      markJobSeen(job.id);
      setActiveJob(null);
      setIsGenerating(false);
      setFailedJobId(null);

      if (saved) {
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
        void syncSiteToAccount(saved).catch(() => {
          // Keep local build smooth even if optional cloud metadata sync fails
        });
      }

      if (job.fallbackUsed && job.usedModel) {
        setFallbackNotice(
          `Primary model had temporary high demand — completed automatically with ${job.usedModel}.`
        );
      } else {
        setFallbackNotice(
          `Server finished building ${job.fullDomain}.`
        );
      }
    },
    [syncSiteToAccount]
  );

  const applyFailedJob = useCallback((job: BuildJob) => {
    markJobSeen(job.id);
    setActiveJob(null);
    setIsGenerating(false);
    setFailedJobId(job.id);
    setDomainName(job.domainName);
    setTld(job.tld);
    setPrompt((prev) => (prev.trim() ? prev : job.prompt || ''));
    setIsSafetyBlock(Boolean(job.blocked));
    setRetryableError(Boolean(job.retryable));
    setErrorMsg(job.error || 'Failed to generate website.');
  }, []);

  const pollJobOnce = useCallback(
    async (jobId: string): Promise<'continue' | 'done'> => {
      try {
        const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`);
        if (res.status === 404) {
          setActiveJob(null);
          setIsGenerating(false);
          return 'done';
        }
        if (!res.ok) {
          return 'continue';
        }
        const payload = await safeReadJson<{
          job?: BuildJob;
          domain?: DomainSite;
        }>(res);
        const job = payload.job;
        if (!job) return 'continue';

        if (job.status === 'running' || job.status === 'queued') {
          setActiveJob(job);
          setIsGenerating(true);
          return 'continue';
        }
        if (job.status === 'completed') {
          applyCompletedJob(job, payload.domain);
          return 'done';
        }
        if (job.status === 'failed') {
          applyFailedJob(job);
          return 'done';
        }
        return 'continue';
      } catch {
        // Resilient to temporary offline / sleep / reboot recovery
        return 'continue';
      }
    },
    [applyCompletedJob, applyFailedJob]
  );

  const startPollingJob = useCallback(
    (jobId: string) => {
      stopPolling();
      pollingJobIdRef.current = jobId;

      const tick = async () => {
        if (pollingJobIdRef.current !== jobId) return;
        const outcome = await pollJobOnce(jobId);
        if (outcome === 'continue' && pollingJobIdRef.current === jobId) {
          pollTimeoutRef.current = window.setTimeout(tick, 1200);
        } else if (outcome === 'done') {
          stopPolling();
        }
      };

      pollTimeoutRef.current = window.setTimeout(tick, 900);
    },
    [pollJobOnce, stopPolling]
  );

  const refreshIntegrationsStatus = async (overrideToken?: string) => {
    try {
      const tokenToUse = overrideToken ?? sessionToken;
      const res = await fetch('/api/integrations/status', {
        headers: tokenToUse
          ? { Authorization: `Bearer ${tokenToUse}` }
          : undefined,
      });
      if (res.ok) {
        const data = await safeReadJson<IntegrationsStatus>(res);
        setIntegrationsStatus(data);
      }
    } catch {
      // Ignore transient status fetch errors
    }
  };

  useEffect(() => {
    let cancelled = false;

    const loadWorkspaceState = async () => {
      try {
        const [domainsRes, jobsRes] = await Promise.all([
          fetch('/api/domains'),
          fetch('/api/jobs'),
        ]);
        const domainsData = await safeReadJson<{ domains?: DomainSite[] }>(domainsRes);
        const jobsData = await safeReadJson<{ jobs?: BuildJob[] }>(jobsRes);

        if (cancelled) return;

        const loadedDomains = Array.isArray(domainsData.domains)
          ? domainsData.domains
          : [];
        serverDomainIdsRef.current = new Set(loadedDomains.map((d) => d.id));
        setDomains(loadedDomains);

        const jobs = Array.isArray(jobsData.jobs) ? jobsData.jobs : [];
        const newestActive = jobs.find(
          (j) => j.status === 'running' || j.status === 'queued'
        );

        if (newestActive) {
          setActiveJob(newestActive);
          setIsGenerating(true);
          setDomainName(newestActive.domainName);
          setTld(newestActive.tld);
          setActiveSiteId(newestActive.siteId ?? null);
          startPollingJob(newestActive.id);
          return;
        }

        const seenIds = readSeenJobIds();
        const newestFinished = jobs[0];
        if (newestFinished && !seenIds.includes(newestFinished.id)) {
          if (newestFinished.status === 'completed' && newestFinished.resultSiteId) {
            const builtSite = loadedDomains.find(
              (d) => d.id === newestFinished.resultSiteId
            );
            applyCompletedJob(newestFinished, builtSite);
          } else if (newestFinished.status === 'failed') {
            applyFailedJob(newestFinished);
          }
        }
      } catch {
        // Keep empty list if initial load fails
      }
    };

    void loadWorkspaceState();
    void refreshIntegrationsStatus();

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [applyCompletedJob, applyFailedJob, startPollingJob, stopPolling]);

  // Immediately re-check active server job when device wakes up or regains network
  useEffect(() => {
    const triggerWakePoll = () => {
      if (document.visibilityState === 'hidden') return;
      const activeId = pollingJobIdRef.current;
      if (activeId) {
        void pollJobOnce(activeId).then((outcome) => {
          if (outcome === 'done') stopPolling();
        });
      }
    };
    window.addEventListener('visibilitychange', triggerWakePoll);
    window.addEventListener('online', triggerWakePoll);
    return () => {
      window.removeEventListener('visibilitychange', triggerWakePoll);
      window.removeEventListener('online', triggerWakePoll);
    };
  }, [pollJobOnce, stopPolling]);

  // Merge saved Google-account chats & sites from Firestore into the workspace
  useEffect(() => {
    if (!user || !user.emailVerified || cloudSites.length === 0) return;

    setDomains((prev) => {
      const byId = new Map<string, DomainSite>();
      for (const local of prev) {
        byId.set(local.id, local);
      }

      for (const cloud of cloudSites) {
        const existing =
          byId.get(cloud.id) ??
          prev.find(
            (d) => d.fullDomain.toLowerCase() === cloud.fullDomain.toLowerCase()
          );

        if (!existing) {
          byId.set(cloud.id, cloud);
          if (cloud.html && !serverDomainIdsRef.current.has(cloud.id)) {
            serverDomainIdsRef.current.add(cloud.id);
            void fetch('/api/domains', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                id: cloud.id,
                domainName: cloud.domainName,
                tld: cloud.tld,
                title: cloud.title,
                summary: cloud.summary,
                html: cloud.html,
                sections: cloud.sections,
                palette: cloud.palette,
                revisions: cloud.revisions,
                published: true,
              }),
            }).catch(() => {});
          }
          continue;
        }

        const revMap = new Map<string, SiteRevision>();
        for (const rev of existing.revisions) revMap.set(rev.id, rev);
        for (const rev of cloud.revisions) {
          if (!revMap.has(rev.id)) revMap.set(rev.id, rev);
        }
        const mergedRevisions = Array.from(revMap.values()).sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );

        byId.set(existing.id, {
          ...existing,
          html: existing.html || cloud.html,
          sections:
            existing.sections.length > 0 ? existing.sections : cloud.sections,
          palette:
            existing.palette.length > 0 ? existing.palette : cloud.palette,
          revisions: mergedRevisions,
        });
      }

      return Array.from(byId.values()).sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
    });
  }, [user, cloudSites]);

  // Backfill local sites & chats to the user's Google account once per sign-in
  useEffect(() => {
    if (!user || !user.emailVerified) {
      backfilledUidRef.current = null;
      return;
    }
    if (domains.length === 0 || backfilledUidRef.current === user.uid) return;
    backfilledUidRef.current = user.uid;

    for (const site of domains.slice(0, 20)) {
      void syncSiteToAccount(site).catch(() => {
        // Ignore individual background backfill errors
      });
    }
  }, [user, domains, syncSiteToAccount]);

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
            const claimData = await safeReadJson<{
              sessionToken?: string;
            }>(claimRes);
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
      const uploaded = await Promise.all(
        list.map(async (file) => {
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
          const payload = await safeReadJson<{
            attachment?: UploadedAttachment;
            error?: string;
          }>(res);
          if (!res.ok || !payload.attachment) {
            throw new Error(payload.error || `Failed to upload ${file.name}`);
          }
          return payload.attachment;
        })
      );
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

  const handleGenerate = async (overrideModel?: GeminiModelId) => {
    if (isGenerating || isUploading) return;
    if (!prompt.trim() && attachments.length === 0) return;

    if (domainConflict) {
      setIsSafetyBlock(false);
      setRetryableError(false);
      setErrorMsg(
        `${previewDomain} is not available — it is already used by "${domainConflict.title}". Pick another domain or click "Open existing".`
      );
      return;
    }

    if (failedJobId) {
      void fetch(`/api/jobs/${encodeURIComponent(failedJobId)}`, {
        method: 'DELETE',
      }).catch(() => {});
      setFailedJobId(null);
    }

    const modelToUse = overrideModel ?? geminiModel;

    setIsGenerating(true);
    setErrorMsg(null);
    setIsSafetyBlock(false);
    setRetryableError(false);
    setFallbackNotice(null);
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
          geminiModel: modelToUse,
          thinkingDepth,
          enableSiteGeminiAi,
        }),
      });

      const data = await safeReadJson<{
        job?: BuildJob;
        error?: string;
        blocked?: boolean;
        retryable?: boolean;
      }>(res);

      if (!res.ok || !data.job) {
        if (data.blocked || res.status === 403) {
          setIsSafetyBlock(true);
        } else if (data.retryable || res.status === 503 || res.status === 429) {
          setRetryableError(true);
        }
        setIsGenerating(false);
        throw new Error(data.error || 'Failed to enqueue website build.');
      }

      setActiveJob(data.job);
      setPrompt('');
      setAttachments([]);
      startPollingJob(data.job.id);
    } catch (err) {
      setIsGenerating(false);
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to build website.'
      );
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
    const data = await safeReadJson<{ domain?: DomainSite; error?: string }>(res);
    if (!res.ok || !data.domain) {
      throw new Error(data.error || 'Failed to rename domain.');
    }
    const updated = data.domain;
    setDomains((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    if (activeSiteId === updated.id) {
      setDomainName(updated.domainName);
      setTld(updated.tld);
    }
    void syncSiteToAccount(updated).catch(() => {});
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
    void removeSiteFromAccount(id).catch(() => {});
  };

  const handleCreateNewSite = () => {
    setActiveSiteId(null);
    let candidateName =
      domains.length === 0 ? 'luminastudio' : `project-${domains.length + 1}`;
    let counter = domains.length + 1;
    while (
      domains.some(
        (d) =>
          d.fullDomain.toLowerCase() ===
          formatSubdomain(candidateName, '.ai').toLowerCase()
      )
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
    setRetryableError(false);
    setFallbackNotice(null);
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
    setIsSafetyBlock(false);
    setRetryableError(false);
    setFallbackNotice(null);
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

      {authError && (
        <div
          role="alert"
          className="bg-red-50 border-b border-red-200 px-4 py-2 text-xs text-red-700 flex items-center justify-between gap-3 shrink-0"
        >
          <span>Google Sign-In: {authError}</span>
          <button
            type="button"
            onClick={clearAuthError}
            aria-label="Dismiss Google sign-in error"
            className="p-1 text-red-500 hover:text-red-800 rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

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

            {/* Google AI Studio Build Conversation */}
            <div className="flex-1 min-h-[180px] rounded-xl border border-slate-200 bg-white flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" aria-hidden="true" />
                  <h2 className="text-xs font-semibold text-slate-900 truncate">
                    {activeSite ? activeSite.title : 'AI Studio Build Chat'}
                  </h2>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {user ? (
                    <span
                      title={`All chat history saved to ${user.email}`}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5"
                    >
                      {isCloudSyncing ? (
                        <Cloud className="w-3 h-3 animate-pulse" aria-hidden="true" />
                      ) : (
                        <Check className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>{isCloudSyncing ? 'Saving' : 'Saved'}</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void signInWithGoogle()}
                      className="text-[11px] font-medium text-blue-700 hover:text-blue-900 underline-offset-2 hover:underline cursor-pointer"
                    >
                      Sign in to save
                    </button>
                  )}
                  {activeSite && (
                    <span className="text-xs text-slate-500 tabular-nums">
                      {activeSite.revisions.length}{' '}
                      {activeSite.revisions.length === 1 ? 'version' : 'versions'}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {activeSite ? (
                  <>
                    {activeSite.revisions.map((rev, index) => (
                      <div key={rev.id} className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                          <span className="font-medium text-slate-700">
                            User · v{index + 1}
                          </span>
                          <span>
                            {new Date(rev.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-900 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                          {rev.prompt}
                        </p>
                        {rev.attachmentNames.length > 0 && (
                          <p className="text-[11px] text-slate-500">
                            Attached: {rev.attachmentNames.join(', ')}
                          </p>
                        )}
                        <div className="pl-2.5 border-l-2 border-blue-200 space-y-1">
                          <div className="text-[11px] font-medium text-blue-700 flex items-center gap-1.5">
                            <span>
                              Gemini{' '}
                              {rev.modelUsed === 'gemini-3.1-flash-lite'
                                ? '3.1 Flash Lite'
                                : '4 Hydrogen'}
                            </span>
                            {rev.fallbackUsed && (
                              <span className="text-slate-500 font-normal">
                                (auto-fallback)
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-700 leading-relaxed">
                            {rev.summary}
                          </p>
                        </div>
                      </div>
                    ))}

                    {activeSite.sections.length > 0 && (
                      <div className="pt-3 border-t border-slate-100">
                        <div className="text-xs font-medium text-slate-700 mb-1">
                          App Sections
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
                      Build any website or app in AI Studio style
                    </p>
                    <p>
                      1. Pick your free subdomain above like{' '}
                      <span className="font-mono text-slate-900">sitename.aistudio.com</span>,{' '}
                      <span className="font-mono text-slate-900">.org</span>, or{' '}
                      <span className="font-mono text-slate-900">.ai</span>.
                    </p>
                    <p>
                      2. Click or drop files onto{' '}
                      <span className="font-semibold text-slate-900">+</span> to attach photos, videos, PDFs, or pasted files.
                    </p>
                    <p>
                      3. Describe your app and press{' '}
                      <span className="font-medium text-slate-900">Run</span>{' '}
                      <span className="font-mono text-[11px] text-slate-500">(⌘↵)</span>. Builds finish directly on the server even if your device shuts down.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {fallbackNotice && !errorMsg && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs text-blue-800 flex items-center justify-between gap-2 shrink-0">
                <span>{fallbackNotice}</span>
                <button
                  type="button"
                  onClick={() => setFallbackNotice(null)}
                  aria-label="Dismiss notice"
                  className="p-0.5 text-blue-600 hover:text-blue-900 rounded cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className={`rounded-xl border px-3.5 py-2.5 text-xs shrink-0 space-y-2 ${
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
                    <div className="space-y-0.5 flex-1">
                      <div className="font-semibold text-amber-950">
                        Account Safety Protection Triggered
                      </div>
                      <p className="leading-relaxed">{errorMsg}</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="leading-relaxed">{errorMsg}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg(null);
                          if (failedJobId) {
                            void fetch(
                              `/api/jobs/${encodeURIComponent(failedJobId)}`,
                              { method: 'DELETE' }
                            ).catch(() => {});
                            setFailedJobId(null);
                          }
                        }}
                        aria-label="Dismiss error"
                        className="p-0.5 text-red-500 hover:text-red-800 rounded cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {retryableError && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleGenerate()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-slate-950 hover:bg-slate-800 rounded-md cursor-pointer"
                        >
                          <RotateCw className="w-3 h-3" aria-hidden="true" />
                          <span>Retry Now</span>
                        </button>
                        {geminiModel !== 'gemini-3.1-flash-lite' && (
                          <button
                            type="button"
                            onClick={() => {
                              setGeminiModel('gemini-3.1-flash-lite');
                              void handleGenerate('gemini-3.1-flash-lite');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-white border border-blue-200 hover:border-blue-400 rounded-md cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" aria-hidden="true" />
                            <span>Switch to 3.1 Flash Lite & Retry</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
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
                onSubmit={() => void handleGenerate()}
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
            previewDomain={activeJob ? activeJob.fullDomain : previewDomain}
            isGenerating={isGenerating}
            buildStage={activeJob?.stage}
            buildStartedAt={activeJob?.createdAt ?? null}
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
          void syncSiteToAccount(updatedSite).catch(() => {});
        }}
      />
    </div>
  );
}
