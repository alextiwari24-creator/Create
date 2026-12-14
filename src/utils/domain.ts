export const DOMAIN_ROOT_LABEL = 'aistudio';

export const SAFE_DOMAIN_LABEL_REGEX = /^[a-z0-9-]{1,63}$/;
export const SAFE_TLD_REGEX = /^\.[a-z0-9]{2,12}$/;

export function sanitizeDomainLabel(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\.aistudio(\.[a-z0-9-]+)?$/i, '')
    .replace(/\.[a-z0-9-]+$/, '')
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 63);
  return cleaned || 'mysite';
}

export function sanitizeDomainTld(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/^\.+/, '')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12);
  const candidate = `.${cleaned || 'com'}`;
  return SAFE_TLD_REGEX.test(candidate) ? candidate : '.com';
}

export function formatSubdomain(domainName: string, tld: string): string {
  const label = sanitizeDomainLabel(domainName);
  const cleanTld = sanitizeDomainTld(tld);
  return `${label}.${DOMAIN_ROOT_LABEL}${cleanTld}`;
}
