import { useEffect, useState } from 'react';
import { Globe, Check, Loader2, CheckCircle2, XCircle } from 'lucide-react';
import { TLD_OPTIONS } from '../data/starters';
import type { DomainSite } from '../types';
import {
  DOMAIN_ROOT_LABEL,
  formatSubdomain,
  sanitizeDomainLabel,
  sanitizeDomainTld,
} from '../utils/domain';
import { safeReadJson } from '../utils/http';

interface DomainInputBarProps {
  domainName: string;
  tld: string;
  onDomainNameChange: (value: string) => void;
  onTldChange: (value: string) => void;
  existingDomains: DomainSite[];
  activeSiteId: string | null;
  savedFullDomain?: string | null;
  onApplyDomainRename?: () => Promise<void>;
  onOpenExistingSite?: (site: DomainSite) => void;
  isRenaming?: boolean;
  renameError?: string | null;
}

interface AvailabilityResponse {
  fullDomain: string;
  available: boolean;
  reason?: 'taken' | 'policy';
  existingSiteId?: string;
  existingSiteTitle?: string;
  message: string;
}

export function DomainInputBar({
  domainName,
  tld,
  onDomainNameChange,
  onTldChange,
  existingDomains,
  activeSiteId,
  savedFullDomain,
  onApplyDomainRename,
  onOpenExistingSite,
  isRenaming = false,
  renameError,
}: DomainInputBarProps) {
  const [customTldMode, setCustomTldMode] = useState(false);
  const [serverCheck, setServerCheck] = useState<AvailabilityResponse | null>(
    null
  );
  const [isChecking, setIsChecking] = useState(false);

  const normalizedName = sanitizeDomainLabel(domainName);
  const normalizedTld = sanitizeDomainTld(tld);
  const fullDomain = formatSubdomain(normalizedName, normalizedTld);

  const localConflict = existingDomains.find(
    (d) =>
      d.fullDomain.toLowerCase() === fullDomain.toLowerCase() &&
      d.id !== activeSiteId
  );

  const isOwnSavedDomain =
    Boolean(activeSiteId) &&
    Boolean(savedFullDomain) &&
    savedFullDomain?.toLowerCase() === fullDomain.toLowerCase();

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    const timer = setTimeout(async () => {
      setIsChecking(true);
      try {
        const params = new URLSearchParams({
          domainName: normalizedName,
          tld: normalizedTld,
          excludeId: activeSiteId || '',
        });
        const res = await fetch(`/api/domains/check?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await safeReadJson<AvailabilityResponse>(res);
        if (!cancelled) {
          setServerCheck(data);
        }
      } catch {
        // Ignore aborted or transient checks
      } finally {
        if (!cancelled) {
          setIsChecking(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [normalizedName, normalizedTld, activeSiteId]);

  const matchedServerCheck =
    serverCheck?.fullDomain.toLowerCase() === fullDomain.toLowerCase()
      ? serverCheck
      : null;

  const isTaken = Boolean(localConflict) || matchedServerCheck?.reason === 'taken';
  const isPolicyBlocked = matchedServerCheck?.reason === 'policy';
  const isNotAvailable = isTaken || isPolicyBlocked;

  const hasUnsavedDomainChange =
    Boolean(savedFullDomain) && savedFullDomain !== fullDomain;

  const isPresetTld = TLD_OPTIONS.includes(
    normalizedTld as (typeof TLD_OPTIONS)[number]
  );

  // Suggest up to 3 free alternative extensions when the current one is taken
  const suggestedFreeTlds = isTaken
    ? ['.com', '.org', '.ai', '.io', '.dev', '.studio']
        .filter((ext) => ext !== normalizedTld)
        .filter(
          (ext) =>
            !existingDomains.some(
              (d) =>
                d.fullDomain.toLowerCase() ===
                  formatSubdomain(normalizedName, ext).toLowerCase() &&
                d.id !== activeSiteId
            )
        )
        .slice(0, 3)
    : [];

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor="custom-domain-input"
          className="text-xs font-medium text-slate-700"
        >
          Custom Domain
        </label>
        <span className="text-xs text-slate-500">
          Free · Unlimited domains
        </span>
      </div>

      {/* Connected Domain Name + Extension Input Group */}
      <div
        className={`flex items-stretch rounded-xl border bg-white transition-all overflow-hidden ${
          isNotAvailable
            ? 'border-red-300 focus-within:border-red-500 focus-within:ring-2 focus-within:ring-red-500/15'
            : 'border-slate-200 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/10'
        }`}
      >
        <div className="pl-3 pr-1.5 flex items-center text-slate-400 shrink-0">
          <Globe className="w-4 h-4" aria-hidden="true" />
        </div>

        <input
          id="custom-domain-input"
          type="text"
          value={domainName}
          onChange={(e) => {
            const raw = e.target.value
              .toLowerCase()
              .replace(/\s+/g, '-')
              .replace(/[^a-z0-9-]/g, '');
            onDomainNameChange(raw);
          }}
          placeholder="sitename"
          aria-label="Site name"
          className="flex-1 min-w-0 py-2.5 px-1 text-sm font-mono text-slate-950 placeholder:text-slate-400 focus:outline-none bg-transparent"
        />

        {/* Constant .aistudio parent subdomain label */}
        <span
          aria-label="Subdomain root"
          className="flex items-center px-2 text-sm font-mono text-slate-500 bg-slate-50/70 border-l border-slate-200 select-none shrink-0"
        >
          .{DOMAIN_ROOT_LABEL}
        </span>

        {/* TLD Selector right after .aistudio */}
        <div className="border-l border-slate-200 bg-slate-50 flex items-center shrink-0">
          {customTldMode ? (
            <div className="flex items-center pr-1.5">
              <input
                type="text"
                value={tld}
                onChange={(e) => {
                  const cleaned = e.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9.]/g, '');
                  onTldChange(
                    cleaned.startsWith('.') ? cleaned : `.${cleaned}`
                  );
                }}
                placeholder=".tech"
                aria-label="Custom domain extension"
                className="w-20 py-2.5 px-2.5 text-sm font-mono font-medium text-blue-700 bg-transparent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setCustomTldMode(false);
                  if (!isPresetTld && (!tld || tld === '.')) {
                    onTldChange('.com');
                  }
                }}
                className="text-xs text-slate-500 hover:text-slate-900 px-1.5 py-1 cursor-pointer"
              >
                List
              </button>
            </div>
          ) : (
            <select
              aria-label="Domain extension"
              value={isPresetTld ? normalizedTld : '__custom__'}
              onChange={(e) => {
                if (e.target.value === '__custom__') {
                  setCustomTldMode(true);
                } else {
                  onTldChange(e.target.value);
                }
              }}
              className="py-2.5 pl-3 pr-7 text-sm font-mono font-medium text-slate-900 bg-transparent focus:outline-none cursor-pointer"
            >
              {TLD_OPTIONS.map((ext) => (
                <option key={ext} value={ext}>
                  {ext}
                </option>
              ))}
              {!isPresetTld && (
                <option value={normalizedTld}>{normalizedTld}</option>
              )}
              <option value="__custom__">Custom...</option>
            </select>
          )}
        </div>
      </div>

      {/* Quick TLD extension buttons */}
      <div className="flex flex-wrap items-center gap-1.5">
        {['.com', '.org', '.ai', '.io', '.dev', '.studio'].map((ext) => {
          const active = normalizedTld === ext && !customTldMode;
          return (
            <button
              key={ext}
              type="button"
              onClick={() => {
                setCustomTldMode(false);
                onTldChange(ext);
              }}
              className={`px-2.5 py-1 text-xs font-mono rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                active
                  ? 'border-blue-600 bg-blue-50 text-blue-700 font-medium'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-950'
              }`}
            >
              {ext}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setCustomTldMode((prev) => !prev)}
          className={`px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            customTldMode
              ? 'border-blue-600 bg-blue-50 text-blue-700 font-medium'
              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-950'
          }`}
        >
          Custom TLD
        </button>
      </div>

      {/* Live Domain Availability Status + Apply Rename */}
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0 flex items-center gap-1.5">
          {isChecking && !localConflict ? (
            <>
              <Loader2 className="w-3.5 h-3.5 text-slate-400 animate-spin shrink-0" />
              <span className="truncate font-mono text-slate-500">
                Checking {fullDomain}...
              </span>
            </>
          ) : isNotAvailable ? (
            <>
              <XCircle
                className="w-3.5 h-3.5 text-red-600 shrink-0"
                aria-hidden="true"
              />
              <span className="truncate text-red-600 font-medium">
                <span className="font-mono">{fullDomain}</span> · Not available
                {isPolicyBlocked ? ' (policy restricted)' : ' (already exists)'}
              </span>
            </>
          ) : isOwnSavedDomain ? (
            <>
              <CheckCircle2
                className="w-3.5 h-3.5 text-slate-600 shrink-0"
                aria-hidden="true"
              />
              <span className="truncate text-slate-600">
                <span className="font-mono">{fullDomain}</span> · Your active site
              </span>
            </>
          ) : (
            <>
              <CheckCircle2
                className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                aria-hidden="true"
              />
              <span className="truncate text-emerald-700 font-medium">
                <span className="font-mono">{fullDomain}</span> · Available · $0.00
              </span>
            </>
          )}
        </div>

        {isTaken && localConflict && onOpenExistingSite && (
          <button
            type="button"
            onClick={() => onOpenExistingSite(localConflict)}
            className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer underline"
          >
            Open existing
          </button>
        )}

        {!isNotAvailable && hasUnsavedDomainChange && onApplyDomainRename && (
          <button
            type="button"
            disabled={isRenaming}
            onClick={onApplyDomainRename}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isRenaming ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Check className="w-3 h-3" />
            )}
            <span>Apply Domain</span>
          </button>
        )}
      </div>

      {/* Quick available alternatives when the typed domain is already taken */}
      {isTaken && suggestedFreeTlds.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
          <span>Try available:</span>
          {suggestedFreeTlds.map((ext) => (
            <button
              key={ext}
              type="button"
              onClick={() => {
                setCustomTldMode(false);
                onTldChange(ext);
              }}
              className="font-mono text-emerald-700 hover:text-emerald-900 underline cursor-pointer"
            >
              {formatSubdomain(normalizedName, ext)}
            </button>
          ))}
        </div>
      )}

      {renameError && (
        <p className="text-xs text-red-600" role="alert">
          {renameError}
        </p>
      )}
    </div>
  );
}
