import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import JSZip from 'jszip';
import {
  ACCOUNT_SAFETY_SYSTEM_POLICY,
  STRICT_SAFETY_SETTINGS,
  auditGeneratedHtml,
  checkDeterministicSafety,
  checkDomainPolicy,
  formatSafetyBlockError,
  screenWithGeminiPolicyGate,
} from './server-safety.js';
import {
  extractFriendlyGeminiError,
  generateContentWithFallback,
  parseGeminiJson,
  type SupportedGeminiModel,
} from './server-gemini.js';
import { createJobStore, type BuildJobRecord } from './server-jobs.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const SITES_FILE = path.join(DATA_DIR, 'sites.json');
const SUBMISSIONS_FILE = path.join(DATA_DIR, 'submissions.json');
const COLLECTIONS_FILE = path.join(DATA_DIR, 'collections.json');
const JOBS_FILE = path.join(DATA_DIR, 'jobs.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
if (!fs.existsSync(SITES_FILE)) {
  fs.writeFileSync(SITES_FILE, '[]', 'utf-8');
}
if (!fs.existsSync(SUBMISSIONS_FILE)) {
  fs.writeFileSync(SUBMISSIONS_FILE, '[]', 'utf-8');
}
if (!fs.existsSync(COLLECTIONS_FILE)) {
  fs.writeFileSync(COLLECTIONS_FILE, '{}', 'utf-8');
}
const jobStore = createJobStore(JOBS_FILE);

interface UploadedAttachmentRecord {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  url: string;
  kind: 'image' | 'video' | 'file';
  diskFilename: string;
}

interface SiteRevisionRecord {
  id: string;
  prompt: string;
  attachmentNames: string[];
  summary: string;
  modelUsed?: string;
  fallbackUsed?: boolean;
  createdAt: string;
}

interface SiteIntegrationsMetadata {
  githubRepoUrl?: string;
  githubPagesUrl?: string;
  githubRepoName?: string;
  itchioUrl?: string;
  itchioGameId?: number;
  itchioSlug?: string;
  uptodownConsoleUrl?: string;
  uptodownAppTitle?: string;
  uptodownPackageSlug?: string;
  lastPublishedAt?: string;
}

interface DomainSiteRecord {
  id: string;
  domainName: string;
  tld: string;
  fullDomain: string;
  title: string;
  summary: string;
  html: string;
  sections: string[];
  palette: string[];
  revisions: SiteRevisionRecord[];
  attachments: UploadedAttachmentRecord[];
  published: boolean;
  hitCount?: number;
  lastVisitedAt?: string;
  externalPublish?: SiteIntegrationsMetadata;
  createdAt: string;
  updatedAt: string;
}

interface SiteSubmissionRecord {
  id: string;
  siteId: string;
  fullDomain: string;
  formName: string;
  fields: Record<string, string>;
  createdAt: string;
}

interface SiteCollectionItemRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  data: Record<string, unknown>;
}

type CollectionsStore = Record<string, Record<string, SiteCollectionItemRecord[]>>;

function readSubmissions(): SiteSubmissionRecord[] {
  try {
    const raw = fs.readFileSync(SUBMISSIONS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSubmissions(records: SiteSubmissionRecord[]): void {
  const tmpFile = `${SUBMISSIONS_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(records, null, 2), 'utf-8');
  fs.renameSync(tmpFile, SUBMISSIONS_FILE);
}

function readCollections(): CollectionsStore {
  try {
    const raw = fs.readFileSync(COLLECTIONS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as CollectionsStore)
      : {};
  } catch {
    return {};
  }
}

function writeCollections(store: CollectionsStore): void {
  const tmpFile = `${COLLECTIONS_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpFile, COLLECTIONS_FILE);
}

function sanitizeCollectionName(input: string): string {
  const cleaned = input.toLowerCase().trim().replace(/[^a-z0-9_-]/g, '');
  return cleaned.slice(0, 64) || 'items';
}

interface GitHubSessionData {
  token: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  profileUrl: string;
}

interface ItchioGameRecord {
  id: number;
  title: string;
  url: string;
  shortText?: string;
  type?: string;
}

interface ItchioSessionData {
  token: string;
  username: string;
  displayName?: string;
  profileUrl: string;
  games: ItchioGameRecord[];
}

interface UptodownSessionData {
  developerName: string;
  profileUrl: string;
  organization?: string;
}

interface IntegrationSession {
  id: string;
  github?: GitHubSessionData;
  itchio?: ItchioSessionData;
  uptodown?: UptodownSessionData;
  updatedAt: number;
}

const integrationSessions = new Map<string, IntegrationSession>();
const oauthStates = new Map<
  string,
  { sessionId: string; provider: 'github' | 'itchio'; redirectUri: string; createdAt: number }
>();
const oauthClaims = new Map<string, { sessionId: string; createdAt: number }>();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getAppBaseUrl(req: express.Request): string {
  const configured = process.env.APP_URL;
  if (configured && configured !== 'MY_APP_URL' && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0] || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0] || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    out[key] = decodeURIComponent(val);
  }
  return out;
}

function getSessionIdFromRequest(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token && integrationSessions.has(token)) {
      return token;
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieId = cookies['dc_session'];
  if (cookieId && integrationSessions.has(cookieId)) {
    return cookieId;
  }
  return null;
}

function getOrCreateSession(req: express.Request, res: express.Response): IntegrationSession {
  const existingId = getSessionIdFromRequest(req);
  if (existingId) {
    const existing = integrationSessions.get(existingId);
    if (existing) {
      existing.updatedAt = Date.now();
      return existing;
    }
  }
  const id = crypto.randomBytes(32).toString('hex');
  const session: IntegrationSession = { id, updatedAt: Date.now() };
  integrationSessions.set(id, session);

  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const cookieFlags = isSecure
    ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/'
    : 'HttpOnly; SameSite=Lax; Path=/';
  res.setHeader('Set-Cookie', `dc_session=${encodeURIComponent(id)}; ${cookieFlags}`);
  return session;
}

function sanitizeRepoName(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  return cleaned || 'domaincraft-site';
}

function resolveUploadDiskPath(diskFilename: string): string | null {
  const safeBase = path.basename(diskFilename);
  const resolved = path.resolve(UPLOADS_DIR, safeBase);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function extractReferencedUploadFilenames(html: string): string[] {
  const matches = new Set<string>();
  const regex = /\/uploads\/([a-zA-Z0-9._-]+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    if (match[1]) {
      matches.add(match[1]);
    }
  }
  return Array.from(matches);
}

async function fetchGitHubProfile(token: string): Promise<GitHubSessionData> {
  const userRes = await fetch('https://api.github.com/user', {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'DomainCraft-App',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!userRes.ok) {
    throw new Error('GitHub authentication failed. Please verify your token or permissions.');
  }
  const userData = (await userRes.json()) as {
    login?: string;
    name?: string;
    avatar_url?: string;
    html_url?: string;
  };
  if (!userData.login) {
    throw new Error('Unable to read GitHub username from profile.');
  }
  return {
    token,
    username: userData.login,
    displayName: userData.name || userData.login,
    avatarUrl: userData.avatar_url,
    profileUrl: userData.html_url || `https://github.com/${userData.login}`,
  };
}

async function fetchItchioProfile(token: string): Promise<ItchioSessionData> {
  const profileRes = await fetch('https://api.itch.io/profile', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!profileRes.ok) {
    throw new Error('itch.io authentication failed. Please check your API key or OAuth token.');
  }
  const profileJson = (await profileRes.json()) as {
    user?: {
      username?: string;
      display_name?: string;
      url?: string;
    };
    errors?: string[];
  };

  if (profileJson.errors?.length) {
    throw new Error(profileJson.errors.join(', '));
  }
  if (!profileJson.user?.username) {
    throw new Error('Unable to read itch.io user profile.');
  }

  let games: ItchioGameRecord[] = [];
  try {
    const gamesRes = await fetch('https://api.itch.io/profile/games', {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (gamesRes.ok) {
      const gamesJson = (await gamesRes.json()) as {
        games?: Array<{
          id: number;
          title: string;
          url: string;
          short_text?: string;
          type?: string;
        }>;
      };
      if (Array.isArray(gamesJson.games)) {
        games = gamesJson.games.map((g) => ({
          id: g.id,
          title: g.title,
          url: g.url,
          shortText: g.short_text,
          type: g.type,
        }));
      }
    }
  } catch {
    // Games list is optional if scope is profile:me only
  }

  return {
    token,
    username: profileJson.user.username,
    displayName: profileJson.user.display_name || profileJson.user.username,
    profileUrl:
      profileJson.user.url || `https://${profileJson.user.username}.itch.io`,
    games,
  };
}

async function publishSiteToGitHub(
  site: DomainSiteRecord,
  gh: GitHubSessionData,
  options: { repoName?: string; isPrivate?: boolean; enablePages?: boolean }
): Promise<{ repoUrl: string; pagesUrl: string; repoName: string }> {
  const repoName = sanitizeRepoName(options.repoName || site.fullDomain);
  const owner = gh.username;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${gh.token}`,
    'User-Agent': 'DomainCraft-App',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };

  let defaultBranch = 'main';
  let repoHtmlUrl = `https://github.com/${owner}/${repoName}`;

  const checkRepo = await fetch(`https://api.github.com/repos/${owner}/${repoName}`, {
    headers,
  });

  if (checkRepo.status === 404) {
    const createRes = await fetch('https://api.github.com/user/repos', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: repoName,
        description: site.summary || `Website for ${site.fullDomain}`,
        private: Boolean(options.isPrivate),
        auto_init: true,
      }),
    });
    if (!createRes.ok) {
      const errBody = (await createRes.json().catch(() => ({}))) as { message?: string };
      throw new Error(errBody.message || 'Failed to create GitHub repository.');
    }
    const createdRepo = (await createRes.json()) as {
      default_branch?: string;
      html_url?: string;
    };
    defaultBranch = createdRepo.default_branch || 'main';
    repoHtmlUrl = createdRepo.html_url || repoHtmlUrl;
  } else if (checkRepo.ok) {
    const existingRepo = (await checkRepo.json()) as {
      default_branch?: string;
      html_url?: string;
    };
    defaultBranch = existingRepo.default_branch || 'main';
    repoHtmlUrl = existingRepo.html_url || repoHtmlUrl;
  } else {
    throw new Error('Unable to access GitHub repository.');
  }

  // Upload any referenced media assets into uploads/<filename>
  const uploadFiles = extractReferencedUploadFilenames(site.html);
  for (const diskFilename of uploadFiles) {
    const resolved = resolveUploadDiskPath(diskFilename);
    if (!resolved || !fs.existsSync(resolved)) continue;
    const contentBase64 = fs.readFileSync(resolved).toString('base64');
    const repoPath = `uploads/${diskFilename}`;

    let existingSha: string | undefined;
    const checkAsset = await fetch(
      `https://api.github.com/repos/${owner}/${repoName}/contents/${repoPath}?ref=${encodeURIComponent(defaultBranch)}`,
      { headers }
    );
    if (checkAsset.ok) {
      const assetData = (await checkAsset.json()) as { sha?: string };
      existingSha = assetData.sha;
    }

    await fetch(`https://api.github.com/repos/${owner}/${repoName}/contents/${repoPath}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: `Upload media asset ${diskFilename}`,
        content: contentBase64,
        branch: defaultBranch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });
  }

  // Rewrite /uploads/ paths to ./uploads/ and point /s/<domain>/api/* to APP_URL when hosted on GitHub Pages
  let portableHtml = site.html.replace(/\/uploads\//g, './uploads/');
  const rawAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (rawAppUrl) {
    const escapedDomain = site.fullDomain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    portableHtml = portableHtml.replace(
      new RegExp(`(['"\`])\\/s\\/${escapedDomain}\\/(api\\/|manifest\\.webmanifest)`, 'g'),
      `$1${rawAppUrl}/s/${site.fullDomain}/$2`
    );
  }

  // Ensure .nojekyll exists so GitHub Pages serves static HTML verbatim without Jekyll stripping {{...}}
  const checkNoJekyll = await fetch(
    `https://api.github.com/repos/${owner}/${repoName}/contents/.nojekyll?ref=${encodeURIComponent(defaultBranch)}`,
    { headers }
  );
  if (checkNoJekyll.status === 404) {
    await fetch(`https://api.github.com/repos/${owner}/${repoName}/contents/.nojekyll`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: 'Disable Jekyll on GitHub Pages',
        content: '',
        branch: defaultBranch,
      }),
    });
  }

  let indexSha: string | undefined;
  const checkIndex = await fetch(
    `https://api.github.com/repos/${owner}/${repoName}/contents/index.html?ref=${encodeURIComponent(defaultBranch)}`,
    { headers }
  );
  if (checkIndex.ok) {
    const indexData = (await checkIndex.json()) as { sha?: string };
    indexSha = indexData.sha;
  }

  const putIndex = await fetch(
    `https://api.github.com/repos/${owner}/${repoName}/contents/index.html`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: `Publish ${site.fullDomain} via DomainCraft`,
        content: Buffer.from(portableHtml, 'utf-8').toString('base64'),
        branch: defaultBranch,
        ...(indexSha ? { sha: indexSha } : {}),
      }),
    }
  );

  if (!putIndex.ok) {
    const errBody = (await putIndex.json().catch(() => ({}))) as { message?: string };
    throw new Error(errBody.message || 'Failed to push index.html to GitHub.');
  }

  let pagesUrl = `https://${owner}.github.io/${repoName}/`;
  if (options.enablePages !== false && !options.isPrivate) {
    const pagesRes = await fetch(`https://api.github.com/repos/${owner}/${repoName}/pages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        source: {
          branch: defaultBranch,
          path: '/',
        },
      }),
    });
    if (pagesRes.ok) {
      const pagesJson = (await pagesRes.json()) as { html_url?: string };
      if (pagesJson.html_url) pagesUrl = pagesJson.html_url;
    } else if (pagesRes.status === 409) {
      const getPages = await fetch(`https://api.github.com/repos/${owner}/${repoName}/pages`, {
        headers,
      });
      if (getPages.ok) {
        const pagesJson = (await getPages.json()) as { html_url?: string };
        if (pagesJson.html_url) pagesUrl = pagesJson.html_url;
      }
    }
  }

  return {
    repoUrl: repoHtmlUrl,
    pagesUrl,
    repoName,
  };
}

async function buildItchioZipBuffer(site: DomainSiteRecord): Promise<Buffer> {
  const zip = new JSZip();
  const portableHtml = site.html.replace(/\/uploads\//g, './uploads/');
  zip.file('index.html', portableHtml);

  const uploadFiles = extractReferencedUploadFilenames(site.html);
  for (const diskFilename of uploadFiles) {
    const resolved = resolveUploadDiskPath(diskFilename);
    if (!resolved || !fs.existsSync(resolved)) continue;
    zip.file(`uploads/${diskFilename}`, fs.readFileSync(resolved));
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function readSites(): DomainSiteRecord[] {
  try {
    const raw = fs.readFileSync(SITES_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSites(sites: DomainSiteRecord[]): void {
  const tmpFile = `${SITES_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(sites, null, 2), 'utf-8');
  fs.renameSync(tmpFile, SITES_FILE);
}

const DOMAIN_ROOT_LABEL = 'aistudio';

function sanitizeDomainName(input: string): string {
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

function sanitizeTld(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/^\.+/, '')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12);
  if (cleaned.length < 2) {
    return '.com';
  }
  return `.${cleaned}`;
}

function formatSubdomain(domainName: string, tld: string): string {
  return `${sanitizeDomainName(domainName)}.${DOMAIN_ROOT_LABEL}${sanitizeTld(tld)}`;
}

function detectAttachmentKind(mimeType: string, filename: string): 'image' | 'video' | 'file' {
  const lower = filename.toLowerCase();
  if (mimeType.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|avif)$/.test(lower)) {
    return 'image';
  }
  if (mimeType.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/.test(lower)) {
    return 'video';
  }
  return 'file';
}

function getGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isTextReadableMime(mimeType: string, filename: string): boolean {
  if (
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    mimeType === 'application/xml' ||
    mimeType === 'application/javascript'
  ) {
    return true;
  }
  return /\.(txt|md|markdown|csv|json|html?|css|js|ts|tsx|jsx|yml|yaml|xml|svg)$/i.test(filename);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '50mb' }));
  app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));

  // Allow GitHub Pages & external static exports of generated sites to call their managed backend APIs
  app.use(['/s/:fullDomain/api', '/s/:fullDomain/manifest.webmanifest'], (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Upload photo, video, or file
  app.post('/api/upload', (req, res) => {
    try {
      const { name, mimeType, size, dataBase64 } = req.body as {
        name?: string;
        mimeType?: string;
        size?: number;
        dataBase64?: string;
      };

      if (!name || !dataBase64) {
        res.status(400).json({ error: 'Missing file name or dataBase64 payload.' });
        return;
      }

      const safeBaseName = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
      const id = crypto.randomUUID();
      const diskFilename = `${id}-${safeBaseName}`;
      const diskPath = path.join(UPLOADS_DIR, diskFilename);

      const strippedBase64 = dataBase64.includes(',')
        ? dataBase64.split(',')[1]
        : dataBase64;
      const buffer = Buffer.from(strippedBase64, 'base64');

      if (buffer.length > 35 * 1024 * 1024) {
        res.status(413).json({ error: 'File exceeds the 35MB single-file upload limit.' });
        return;
      }

      fs.writeFileSync(diskPath, buffer);

      const resolvedMime = mimeType || 'application/octet-stream';
      const kind = detectAttachmentKind(resolvedMime, safeBaseName);
      const record: UploadedAttachmentRecord = {
        id,
        name: name,
        mimeType: resolvedMime,
        size: size ?? buffer.length,
        url: `/uploads/${diskFilename}`,
        kind,
        diskFilename,
      };

      res.json({ attachment: record });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Upload failed';
      res.status(500).json({ error: message });
    }
  });

  // List all custom domain websites
  app.get('/api/domains', (_req, res) => {
    const sites = readSites().sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
    res.json({ domains: sites });
  });

  // Check custom domain availability (taken by existing site or policy-restricted)
  app.get('/api/domains/check', (req, res) => {
    const rawName = typeof req.query.domainName === 'string' ? req.query.domainName : 'mysite';
    const rawTld = typeof req.query.tld === 'string' ? req.query.tld : '.com';
    const excludeId = typeof req.query.excludeId === 'string' ? req.query.excludeId.trim() : '';

    const cleanName = sanitizeDomainName(rawName);
    const cleanTld = sanitizeTld(rawTld);
    const fullDomain = formatSubdomain(cleanName, cleanTld);

    const policyCheck = checkDomainPolicy(fullDomain);
    if (!policyCheck.allowed) {
      res.json({
        fullDomain,
        available: false,
        reason: 'policy',
        message: policyCheck.reason || `${fullDomain} is not available.`,
      });
      return;
    }

    const sites = readSites();
    const existing = sites.find(
      (s) => s.fullDomain.toLowerCase() === fullDomain.toLowerCase() && s.id !== excludeId
    );

    if (existing) {
      res.json({
        fullDomain,
        available: false,
        reason: 'taken',
        existingSiteId: existing.id,
        existingSiteTitle: existing.title,
        message: `${fullDomain} is not available — already registered.`,
      });
      return;
    }

    res.json({
      fullDomain,
      available: true,
      message: `${fullDomain} is available for free.`,
    });
  });

  // Create or save a custom domain website manually / publish
  app.post('/api/domains', (req, res) => {
    try {
      const {
        id,
        domainName,
        tld,
        title,
        summary,
        html,
        sections,
        palette,
        revisions,
        attachments,
        published,
      } = req.body as Partial<DomainSiteRecord>;

      const cleanName = sanitizeDomainName(domainName || 'mysite');
      const cleanTld = sanitizeTld(tld || '.com');
      const fullDomain = formatSubdomain(cleanName, cleanTld);

      if (!html) {
        res.status(400).json({ error: 'Website HTML is required to save a domain.' });
        return;
      }

      const manualSafety = checkDeterministicSafety({
        fullDomain,
        prompt: title || '',
        html,
      });
      if (!manualSafety.allowed) {
        res.status(403).json({
          error: formatSafetyBlockError(manualSafety),
          blocked: true,
          category: manualSafety.category,
        });
        return;
      }

      const sites = readSites();
      const now = new Date().toISOString();
      const existingIndex = sites.findIndex(
        (site) => (id && site.id === id) || site.fullDomain === fullDomain
      );

      if (existingIndex >= 0) {
        const current = sites[existingIndex];
        const updated: DomainSiteRecord = {
          ...current,
          domainName: cleanName,
          tld: cleanTld,
          fullDomain,
          title: title || current.title,
          summary: summary || current.summary,
          html,
          sections: sections || current.sections,
          palette: palette || current.palette,
          revisions:
            Array.isArray(revisions) && revisions.length > current.revisions.length
              ? revisions
              : current.revisions,
          attachments: attachments || current.attachments,
          published: published ?? true,
          updatedAt: now,
        };
        sites[existingIndex] = updated;
        writeSites(sites);
        res.json({ domain: updated });
        return;
      }

      const created: DomainSiteRecord = {
        id: id || crypto.randomUUID(),
        domainName: cleanName,
        tld: cleanTld,
        fullDomain,
        title: title || fullDomain,
        summary: summary || 'Custom AI-generated website.',
        html,
        sections: sections || [],
        palette: palette || [],
        revisions: Array.isArray(revisions) ? revisions : [],
        attachments: attachments || [],
        published: published ?? true,
        createdAt: now,
        updatedAt: now,
      };
      sites.unshift(created);
      writeSites(sites);
      res.json({ domain: created });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save domain.';
      res.status(500).json({ error: message });
    }
  });

  // Update domain name, TLD, or published state
  app.patch('/api/domains/:id', (req, res) => {
    try {
      const { id } = req.params;
      const { domainName, tld, published, html, title } = req.body as Partial<DomainSiteRecord>;
      const sites = readSites();
      const idx = sites.findIndex((s) => s.id === id);

      if (idx === -1) {
        res.status(404).json({ error: 'Domain site not found.' });
        return;
      }

      const existing = sites[idx];
      const nextName = domainName !== undefined ? sanitizeDomainName(domainName) : existing.domainName;
      const nextTld = tld !== undefined ? sanitizeTld(tld) : existing.tld;
      const nextFullDomain = formatSubdomain(nextName, nextTld);

      const conflict = sites.find((s, i) => i !== idx && s.fullDomain === nextFullDomain);
      if (conflict) {
        res.status(409).json({
          error: `The domain ${nextFullDomain} is already assigned to another site in your workspace.`,
        });
        return;
      }

      const patchSafety = checkDeterministicSafety({
        fullDomain: nextFullDomain,
        prompt: title ?? existing.title,
        html: html ?? existing.html,
      });
      if (!patchSafety.allowed) {
        res.status(403).json({
          error: formatSafetyBlockError(patchSafety),
          blocked: true,
          category: patchSafety.category,
        });
        return;
      }

      const updated: DomainSiteRecord = {
        ...existing,
        domainName: nextName,
        tld: nextTld,
        fullDomain: nextFullDomain,
        published: published !== undefined ? published : existing.published,
        html: html !== undefined ? html : existing.html,
        title: title !== undefined ? title : existing.title,
        updatedAt: new Date().toISOString(),
      };

      sites[idx] = updated;
      writeSites(sites);
      res.json({ domain: updated });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update domain.';
      res.status(500).json({ error: message });
    }
  });

  // Delete a custom domain website
  app.delete('/api/domains/:id', (req, res) => {
    const { id } = req.params;
    const sites = readSites();
    const filtered = sites.filter((s) => s.id !== id);
    if (filtered.length === sites.length) {
      res.status(404).json({ error: 'Domain not found.' });
      return;
    }
    writeSites(filtered);
    res.json({ ok: true });
  });

  // Prompt Box Gemini AI Assistant (enhance prompt or suggest ideas)
  app.post('/api/gemini/assist', async (req, res) => {
    try {
      const {
        mode,
        prompt = '',
        fullDomain = 'mysite.aistudio.ai',
        currentHtml,
        attachmentNames = [],
        geminiModel,
      } = req.body as {
        mode?: 'enhance' | 'ideas';
        prompt?: string;
        fullDomain?: string;
        currentHtml?: string;
        attachmentNames?: string[];
        geminiModel?: string;
      };

      const selectedModel: SupportedGeminiModel =
        geminiModel === 'gemini-3.1-flash-lite'
          ? 'gemini-3.1-flash-lite'
          : 'gemini-4-hydrogen';

      const ai = getGenAIClient();

      const gate = await screenWithGeminiPolicyGate(ai, {
        surface: 'assist',
        fullDomain,
        prompt,
        extraContext: attachmentNames.join(', '),
      });
      if (!gate.allowed) {
        res.status(403).json({
          error: formatSafetyBlockError(gate),
          blocked: true,
          category: gate.category,
        });
        return;
      }

      if (mode === 'ideas') {
        const ideasPrompt = [
          `Custom Domain: ${fullDomain}`,
          currentHtml
            ? 'Context: The user already has a live website and wants upgrade/feature ideas.'
            : 'Context: The user is creating a brand new website.',
          prompt.trim() ? `Current draft idea: ${prompt.trim()}` : '',
          attachmentNames.length > 0
            ? `Uploaded files/media: ${attachmentNames.join(', ')}`
            : '',
          'Generate 3 distinct, concrete, high-craft website prompts (or upgrade prompts if an existing site is present) tailored specifically to this domain.',
        ]
          .filter(Boolean)
          .join('\n');

        const { response, usedModel, fallbackUsed } = await generateContentWithFallback(ai, {
          primaryModel: selectedModel,
          contents: ideasPrompt,
          thinkingDepth: 'MINIMAL',
          config: {
            safetySettings: STRICT_SAFETY_SETTINGS,
            systemInstruction:
              `${ACCOUNT_SAFETY_SYSTEM_POLICY}\n\nYou are a creative director and web architect. Return 3 concise, safe, policy-compliant website prompt ideas tailored to the domain. Keep each label under 5 words and each prompt 1-2 rich sentences ready to paste into a website builder.`,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                ideas: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: {
                        type: Type.STRING,
                        description: 'Short 2-5 word title for the concept.',
                      },
                      prompt: {
                        type: Type.STRING,
                        description: '1-2 sentence website build prompt.',
                      },
                    },
                    required: ['label', 'prompt'],
                  },
                },
              },
              required: ['ideas'],
            },
          },
        });

        const parsed = parseGeminiJson<{
          ideas?: Array<{ label: string; prompt: string }>;
        }>(response.text);
        res.json({ ideas: (parsed.ideas || []).slice(0, 3), usedModel, fallbackUsed });
        return;
      }

      const enhanceRequest = [
        `Custom Domain: ${fullDomain}`,
        currentHtml ? 'Task: Refine/expand a website update prompt.' : 'Task: Expand a website creation prompt.',
        prompt.trim()
          ? `User draft prompt: "${prompt.trim()}"`
          : 'User has not typed a draft yet — craft an inspiring, cohesive website prompt tailored to the custom domain.',
        attachmentNames.length > 0
          ? `User attached these media/files: ${attachmentNames.join(', ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const { response, usedModel, fallbackUsed } = await generateContentWithFallback(ai, {
        primaryModel: selectedModel,
        contents: enhanceRequest,
        thinkingDepth: 'MINIMAL',
        config: {
          safetySettings: STRICT_SAFETY_SETTINGS,
          systemInstruction:
            `${ACCOUNT_SAFETY_SYSTEM_POLICY}\n\nYou rewrite rough user ideas into clear, specific, production-grade website builder prompts (2-4 crisp sentences covering visual style, layout sections, typography feel, and interactive features). Return ONLY the rewritten prompt text with no quotes, markdown headings, or preamble.`,
        },
      });

      const enhancedPrompt = (response.text ?? '').trim();
      if (!enhancedPrompt) {
        throw new Error('Gemini returned an empty prompt enhancement.');
      }

      res.json({ enhancedPrompt, usedModel, fallbackUsed });
    } catch (error) {
      const friendly = extractFriendlyGeminiError(error);
      res.status(friendly.status).json({
        error: friendly.message,
        retryable: friendly.retryable,
      });
    }
  });

  const activeBackgroundJobIds = new Set<string>();

  async function executeBuildJobInBackground(
    job: BuildJobRecord,
    overrideCurrentHtml?: string
  ): Promise<void> {
    if (activeBackgroundJobIds.has(job.id)) return;
    activeBackgroundJobIds.add(job.id);

    try {
      const ai = getGenAIClient();
      const attachments = job.attachments || [];
      const currentSitesSnapshot = readSites();
      const existingSiteForHtml = job.siteId
        ? currentSitesSnapshot.find((s) => s.id === job.siteId)
        : undefined;
      const currentHtml = overrideCurrentHtml ?? existingSiteForHtml?.html;

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];
      const mediaInstructions: string[] = [];

      for (const att of attachments) {
        const diskFilename = att.diskFilename || path.basename(att.url);
        const diskPath = resolveUploadDiskPath(diskFilename);
        if (!diskPath || !fs.existsSync(diskPath)) {
          continue;
        }

        const fileBuffer = fs.readFileSync(diskPath);
        const sizeMB = fileBuffer.length / (1024 * 1024);

        if (att.kind === 'image') {
          if (sizeMB <= 15) {
            parts.push({
              inlineData: {
                mimeType: att.mimeType || 'image/jpeg',
                data: fileBuffer.toString('base64'),
              },
            });
          }
          mediaInstructions.push(
            `- PHOTO "${att.name}" (${att.mimeType}): Embed this real uploaded photo in the website using <img src="${att.url}" alt="..." class="..." />`
          );
        } else if (att.kind === 'video') {
          if (sizeMB <= 15) {
            parts.push({
              inlineData: {
                mimeType: att.mimeType || 'video/mp4',
                data: fileBuffer.toString('base64'),
              },
            });
          }
          mediaInstructions.push(
            `- VIDEO "${att.name}" (${att.mimeType}): Embed this real uploaded video in the website using <video src="${att.url}" controls autoplay muted loop playsinline class="..."></video>`
          );
        } else if (att.mimeType === 'application/pdf' && sizeMB <= 15) {
          parts.push({
            inlineData: {
              mimeType: 'application/pdf',
              data: fileBuffer.toString('base64'),
            },
          });
          mediaInstructions.push(
            `- DOCUMENT PDF "${att.name}": Extract the branding, details, pricing, copy, or portfolio facts from this PDF and use them on the website. You may also provide a download link to "${att.url}" if relevant.`
          );
        } else if (isTextReadableMime(att.mimeType, att.name)) {
          const textContent = fileBuffer.toString('utf-8').slice(0, 45000);
          parts.push({
            text: `Attached file "${att.name}" contents:\n\`\`\`\n${textContent}\n\`\`\``,
          });
          mediaInstructions.push(
            `- FILE "${att.name}": Incorporate the real data/copy/structure from this file into the website.`
          );
        } else {
          mediaInstructions.push(
            `- FILE "${att.name}" (${att.mimeType}): Available for download at "${att.url}".`
          );
        }
      }

      const gateParts = [...parts];

      const systemInstruction = `${ACCOUNT_SAFETY_SYSTEM_POLICY}\n\nYou are a senior web designer and front-end engineer building complete, bespoke, production-grade standalone HTML5 websites with a real managed server backend.

Rules for every generated website:
1. Return a single, complete, valid HTML5 document (<!DOCTYPE html> ... </html>) that looks crafted by a top design studio. Keep code clean, concise, and fast-rendering without verbose HTML comments or bloated inline SVG paths.
2. Include Tailwind CSS via <script src="https://cdn.tailwindcss.com"></script> and load intentional Google Fonts (e.g., Plus Jakarta Sans, Bricolage Grotesque, Playfair Display, DM Sans, JetBrains Mono) in <head>.
3. Tailor the visual identity, typography, palette, layout, and interactive vanilla JS features (working tabs, mobile menu, interactive galleries, smooth section navigation) specifically to the brand and custom domain "${job.fullDomain}".
4. CRITICAL BACKEND SERVER RULE: Our server automatically hosts a real backend API for "${job.fullDomain}":
   - For ANY contact form, newsletter signup, booking, waitlist, or lead form, wire its submit handler with fetch('/s/${job.fullDomain}/api/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ formName: '...', ...fields }) }) and show a real loading & confirmation UI after the server responds!
   - If the website needs persistent dynamic data (e.g., comments, guestbook entries, reservations, catalog items, posts, tasks, or orders), wire it to our managed REST collection endpoints:
     - GET /s/${job.fullDomain}/api/data/<collection> -> returns { items: [{ id, createdAt, data }] }
     - POST /s/${job.fullDomain}/api/data/<collection> -> body JSON object, returns { item: { id, createdAt, data } }
     - DELETE /s/${job.fullDomain}/api/data/<collection>/<id>
    - If the website includes a Gemini AI assistant, smart Q&A, or AI concierge (${job.enableSiteGeminiAi ? 'REQUIRED: Build a sleek, functional on-page Gemini AI assistant drawer or section tailored to this brand!' : 'optional if requested'}), wire it directly to our managed Gemini AI endpoint:
      - POST /s/${job.fullDomain}/api/ai with JSON body { message: "...", history: [{ role: "user" | "model", text: "..." }] } -> returns { reply: "..." }
      - Show a responsive loading state while awaiting Gemini and render the reply cleanly (never embed or prompt for API keys in the HTML).
   - Always include clean fallback error handling in client JS so the site works seamlessly in both live preview and standalone hosting.
   - SEARCH & URL SAFETY RULE: Never add restrictive HTML pattern="..." attributes on search inputs or text inputs; always use encodeURIComponent(...) when placing user search input into URLs or fetch() queries; never pass raw user input into document.querySelector(...) or new RegExp(...) (use safe .toLowerCase().includes(...) matching or CSS.escape(...)); and always wrap history.pushState / replaceState in try { ... } catch {} so preview iframes never throw.
5. CRITICAL MEDIA RULE: If the user uploaded photos or videos (listed with /uploads/... URLs), you MUST embed EVERY uploaded photo (<img src="/uploads/..." ...>) and EVERY uploaded video (<video src="/uploads/..." controls autoplay muted loop playsinline ...></video>) prominently and tastefully inside the website layout (hero, showcase, gallery, about). Never replace uploaded assets with broken external URLs!
6. Do NOT use fragile external placeholder image URLs like unsplash.com or picsum.photos. If additional visual accents are needed beyond uploaded media, craft crisp lightweight inline SVG illustrations or CSS gradients.
7. Design with editorial restraint: clean spacing, clear typographic hierarchy, accessible contrast (>= 4.5:1), responsive mobile + desktop layout, no cheesy purple AI glow, no fake "99/100" scorecards, and an authentic footer referencing "${job.fullDomain}".
8. If CURRENT_HTML is provided, modify and enhance that existing website according to the user's new instructions while preserving existing uploaded media unless asked to replace them.`;

      const userPromptParts = [
        `Target Custom Domain: ${job.fullDomain}`,
        `User Request: ${job.prompt.trim() || 'Build a bespoke website showcasing the attached files and media.'}`,
      ];

      if (job.enableSiteGeminiAi) {
        userPromptParts.push(
          `On-Site Gemini AI Requirement: Include a helpful, brand-matched interactive Gemini AI assistant widget or section powered by POST /s/${job.fullDomain}/api/ai.`
        );
      }

      if (mediaInstructions.length > 0) {
        userPromptParts.push(`Uploaded User Media & Files to Incorporate:\n${mediaInstructions.join('\n')}`);
      }

      if (currentHtml) {
        userPromptParts.push(
          `CURRENT_HTML (refine and update this existing website based on the new User Request above):\n\`\`\`html\n${currentHtml.slice(0, 48000)}\n\`\`\``
        );
      }

      parts.push({ text: userPromptParts.join('\n\n') });

      jobStore.updateJob(job.id, {
        status: 'running',
        stage: `Generating ${job.fullDomain} on server...`,
      });

      const [preflightSafety, generationResult] = await Promise.all([
        screenWithGeminiPolicyGate(ai, {
          surface: 'generate',
          fullDomain: job.fullDomain,
          prompt: job.prompt.trim(),
          extraContext: mediaInstructions.join('\n'),
          multimodalParts: gateParts,
        }),
        generateContentWithFallback(ai, {
          primaryModel: job.geminiModel,
          contents: { parts },
          thinkingDepth: job.thinkingDepth,
          config: {
            safetySettings: STRICT_SAFETY_SETTINGS,
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: {
                  type: Type.STRING,
                  description: 'Short title for the generated website.',
                },
                summary: {
                  type: Type.STRING,
                  description: 'Concise 1-sentence summary of what was designed or updated.',
                },
                sections: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'List of main page sections included in the site.',
                },
                palette: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '3 to 5 hex color codes used in the design.',
                },
                html: {
                  type: Type.STRING,
                  description: 'Complete valid standalone HTML5 document string.',
                },
              },
              required: ['title', 'summary', 'sections', 'palette', 'html'],
            },
          },
        }),
      ]);

      if (!preflightSafety.allowed) {
        jobStore.updateJob(job.id, {
          status: 'failed',
          stage: 'Blocked by policy guard',
          error: formatSafetyBlockError(preflightSafety),
          blocked: true,
          retryable: false,
          completedAt: new Date().toISOString(),
        });
        return;
      }

      const { response, usedModel, fallbackUsed } = generationResult;
      const blockReason = response.promptFeedback?.blockReason;
      const finishReason = response.candidates?.[0]?.finishReason;
      if (blockReason || finishReason === 'SAFETY' || finishReason === 'PROHIBITED_CONTENT') {
        jobStore.updateJob(job.id, {
          status: 'failed',
          stage: 'Blocked by policy guard',
          error:
            'Blocked (Google AI Studio Policy): This website request triggered safety filters and was stopped to protect your account.',
          blocked: true,
          retryable: false,
          completedAt: new Date().toISOString(),
        });
        return;
      }

      const parsed = parseGeminiJson<{
        title?: string;
        summary?: string;
        sections?: string[];
        palette?: string[];
        html?: string;
      }>(response.text);

      if (!parsed.html || !parsed.html.includes('<')) {
        throw new Error('The model returned an incomplete HTML document. Please try again.');
      }

      const htmlAudit = auditGeneratedHtml(parsed.html, job.fullDomain);
      if (!htmlAudit.allowed) {
        jobStore.updateJob(job.id, {
          status: 'failed',
          stage: 'Blocked by policy guard',
          error: formatSafetyBlockError(htmlAudit),
          blocked: true,
          retryable: false,
          completedAt: new Date().toISOString(),
        });
        return;
      }

      const sites = readSites();
      const now = new Date().toISOString();
      const revision: SiteRevisionRecord = {
        id: crypto.randomUUID(),
        prompt: job.prompt.trim() || `Uploaded ${attachments.length} attachment(s)`,
        attachmentNames: attachments.map((a) => a.name),
        summary: parsed.summary || 'Generated website update.',
        modelUsed: usedModel,
        fallbackUsed,
        createdAt: now,
      };

      let savedSite: DomainSiteRecord;
      const existingIdx = job.siteId
        ? sites.findIndex((s) => s.id === job.siteId)
        : sites.findIndex((s) => s.fullDomain.toLowerCase() === job.fullDomain.toLowerCase());

      if (existingIdx >= 0) {
        const existing = sites[existingIdx];
        const mergedAttachments = [...existing.attachments];
        for (const att of attachments) {
          if (!mergedAttachments.some((m) => m.id === att.id)) {
            mergedAttachments.push(att);
          }
        }
        savedSite = {
          ...existing,
          domainName: job.domainName,
          tld: job.tld,
          fullDomain: job.fullDomain,
          title: parsed.title || existing.title,
          summary: parsed.summary || existing.summary,
          html: parsed.html,
          sections: parsed.sections || [],
          palette: parsed.palette || [],
          revisions: [...existing.revisions, revision],
          attachments: mergedAttachments,
          published: true,
          updatedAt: now,
        };
        sites[existingIdx] = savedSite;
      } else {
        savedSite = {
          id: job.siteId || crypto.randomUUID(),
          domainName: job.domainName,
          tld: job.tld,
          fullDomain: job.fullDomain,
          title: parsed.title || job.fullDomain,
          summary: parsed.summary || 'Custom AI website.',
          html: parsed.html,
          sections: parsed.sections || [],
          palette: parsed.palette || [],
          revisions: [revision],
          attachments,
          published: true,
          createdAt: now,
          updatedAt: now,
        };
        sites.unshift(savedSite);
      }

      writeSites(sites);
      jobStore.updateJob(job.id, {
        status: 'completed',
        stage: 'Completed on server',
        resultSiteId: savedSite.id,
        usedModel,
        fallbackUsed,
        completedAt: now,
      });
    } catch (error) {
      const friendly = extractFriendlyGeminiError(error);
      console.error('Background build job error:', error);
      jobStore.updateJob(job.id, {
        status: 'failed',
        stage: 'Failed',
        error: friendly.message,
        retryable: friendly.retryable,
        completedAt: new Date().toISOString(),
      });
    } finally {
      activeBackgroundJobIds.delete(job.id);
    }
  }

  // Enqueue website generation directly on server so builds finish even if the user device shuts down
  app.post('/api/generate', (req, res) => {
    try {
      const {
        siteId,
        prompt,
        domainName,
        tld,
        currentHtml,
        attachments = [],
        geminiModel,
        thinkingDepth,
        enableSiteGeminiAi = false,
      } = req.body as {
        siteId?: string;
        prompt?: string;
        domainName?: string;
        tld?: string;
        currentHtml?: string;
        attachments?: UploadedAttachmentRecord[];
        geminiModel?: string;
        thinkingDepth?: string;
        enableSiteGeminiAi?: boolean;
      };

      if (!prompt?.trim() && attachments.length === 0) {
        res.status(400).json({ error: 'Please enter a website prompt or attach a file, photo, or video.' });
        return;
      }

      const selectedModel: SupportedGeminiModel =
        geminiModel === 'gemini-3.1-flash-lite'
          ? 'gemini-3.1-flash-lite'
          : 'gemini-4-hydrogen';

      const requestedThinkingDepth: 'LOW' | 'HIGH' | 'XHIGH' =
        thinkingDepth === 'HIGH'
          ? 'HIGH'
          : thinkingDepth === 'XHIGH'
            ? 'XHIGH'
            : 'LOW';

      const cleanName = sanitizeDomainName(domainName || 'mysite');
      const cleanTld = sanitizeTld(tld || '.com');
      const fullDomain = formatSubdomain(cleanName, cleanTld);

      const currentSites = readSites();
      const domainConflict = currentSites.find(
        (s) => s.fullDomain.toLowerCase() === fullDomain.toLowerCase() && s.id !== siteId
      );
      if (domainConflict) {
        res.status(409).json({
          error: `${fullDomain} is not available — this domain is already in use by "${domainConflict.title}". Pick another domain or open that site to update it.`,
          domainTaken: true,
        });
        return;
      }

      const attachmentSummary = attachments
        .map((att) => `${att.kind}: ${att.name}`)
        .join('\n');
      const deterministicPrecheck = checkDeterministicSafety({
        fullDomain,
        prompt: [prompt?.trim(), attachmentSummary].filter(Boolean).join('\n'),
      });
      if (!deterministicPrecheck.allowed) {
        res.status(403).json({
          error: formatSafetyBlockError(deterministicPrecheck),
          blocked: true,
          category: deterministicPrecheck.category,
        });
        return;
      }

      const now = new Date().toISOString();
      const job: BuildJobRecord = {
        id: crypto.randomUUID(),
        siteId,
        domainName: cleanName,
        tld: cleanTld,
        fullDomain,
        prompt: prompt?.trim() || '',
        attachmentNames: attachments.map((a) => a.name),
        attachmentIds: attachments.map((a) => a.id),
        attachments,
        geminiModel: selectedModel,
        thinkingDepth: requestedThinkingDepth,
        enableSiteGeminiAi: Boolean(enableSiteGeminiAi),
        status: 'running',
        stage: `Running ${fullDomain} on server...`,
        createdAt: now,
        updatedAt: now,
      };

      jobStore.createJob(job);
      void executeBuildJobInBackground(job, currentHtml);

      res.status(202).json({ job });
    } catch (error) {
      const friendly = extractFriendlyGeminiError(error);
      console.error('Generation enqueue error:', error);
      res.status(friendly.status).json({
        error: friendly.message,
        retryable: friendly.retryable,
      });
    }
  });

  // List server build jobs (allows device reconnection / post-shutdown recovery)
  app.get('/api/jobs', (_req, res) => {
    const jobs = jobStore.listJobs().map(({ attachments: _att, ...rest }) => rest);
    res.json({ jobs });
  });

  // Poll single server build job status + finished site payload
  app.get('/api/jobs/:id', (req, res) => {
    const job = jobStore.getJob(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Build job not found.' });
      return;
    }
    const { attachments: _att, ...safeJob } = job;
    let domain: DomainSiteRecord | undefined;
    if (job.status === 'completed' && job.resultSiteId) {
      domain = readSites().find((s) => s.id === job.resultSiteId);
    }
    res.json({ job: safeJob, domain });
  });

  // Dismiss/remove a finished or failed job record
  app.delete('/api/jobs/:id', (req, res) => {
    jobStore.deleteJob(req.params.id);
    res.json({ ok: true });
  });

  // Resume any in-flight server jobs if the server restarted mid-build
  for (const pendingJob of jobStore.listJobs()) {
    if (pendingJob.status === 'running' || pendingJob.status === 'queued') {
      void executeBuildJobInBackground(pendingJob);
    }
  }

  // --- Integration & Account Connection Routes (GitHub & itch.io) ---
  app.get('/api/integrations/status', (req, res) => {
    const baseUrl = getAppBaseUrl(req);
    const sessionId = getSessionIdFromRequest(req);
    const session = sessionId ? integrationSessions.get(sessionId) : undefined;

    res.json({
      github: session?.github
        ? {
            connected: true,
            username: session.github.username,
            displayName: session.github.displayName,
            avatarUrl: session.github.avatarUrl,
            profileUrl: session.github.profileUrl,
          }
        : { connected: false },
      itchio: session?.itchio
        ? {
            connected: true,
            username: session.itchio.username,
            displayName: session.itchio.displayName,
            profileUrl: session.itchio.profileUrl,
            games: session.itchio.games,
          }
        : { connected: false, games: [] },
      uptodown: session?.uptodown
        ? {
            connected: true,
            developerName: session.uptodown.developerName,
            profileUrl: session.uptodown.profileUrl,
            organization: session.uptodown.organization,
          }
        : { connected: false },
      oauthConfigured: {
        github: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
        itchio: Boolean(process.env.ITCHIO_CLIENT_ID),
      },
      callbackUrls: {
        github: `${baseUrl}/auth/github/callback`,
        itchio: `${baseUrl}/auth/itchio/callback`,
      },
    });
  });

  app.post('/api/integrations/claim', (req, res) => {
    const { claimCode } = req.body as { claimCode?: string };
    if (!claimCode || !oauthClaims.has(claimCode)) {
      res.status(400).json({ error: 'Invalid or expired authorization claim.' });
      return;
    }
    const claim = oauthClaims.get(claimCode)!;
    oauthClaims.delete(claimCode);
    if (Date.now() - claim.createdAt > 5 * 60 * 1000) {
      res.status(400).json({ error: 'Authorization claim expired.' });
      return;
    }
    res.json({ sessionToken: claim.sessionId });
  });

  // GitHub OAuth URL
  app.get('/api/integrations/github/auth-url', (req, res) => {
    const clientId = process.env.GITHUB_CLIENT_ID;
    const clientSecret = process.env.GITHUB_CLIENT_SECRET;
    const baseUrl = getAppBaseUrl(req);
    const redirectUri = `${baseUrl}/auth/github/callback`;

    if (!clientId || !clientSecret) {
      res.status(400).json({
        error: 'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets, or connect with a GitHub Personal Access Token below.',
        callbackUrl: redirectUri,
      });
      return;
    }

    const session = getOrCreateSession(req, res);
    const state = crypto.randomBytes(24).toString('hex');
    oauthStates.set(state, {
      sessionId: session.id,
      provider: 'github',
      redirectUri,
      createdAt: Date.now(),
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'repo read:user',
      state,
    });
    res.json({ url: `https://github.com/login/oauth/authorize?${params.toString()}` });
  });

  // GitHub OAuth Callback
  const githubCallbackHandler = async (req: express.Request, res: express.Response) => {
    try {
      const code = typeof req.query.code === 'string' ? req.query.code : '';
      const state = typeof req.query.state === 'string' ? req.query.state : '';

      const stateData = state ? oauthStates.get(state) : undefined;
      if (!stateData || stateData.provider !== 'github') {
        res.status(400).send('Invalid or expired OAuth state.');
        return;
      }
      oauthStates.delete(state);

      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: process.env.GITHUB_CLIENT_ID,
          client_secret: process.env.GITHUB_CLIENT_SECRET,
          code,
          redirect_uri: stateData.redirectUri,
        }),
      });
      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        error_description?: string;
      };
      if (!tokenJson.access_token) {
        throw new Error(tokenJson.error_description || 'GitHub did not return an access token.');
      }

      const ghProfile = await fetchGitHubProfile(tokenJson.access_token);
      const session = integrationSessions.get(stateData.sessionId) || {
        id: stateData.sessionId,
        updatedAt: Date.now(),
      };
      session.github = ghProfile;
      session.updatedAt = Date.now();
      integrationSessions.set(session.id, session);

      const claimCode = crypto.randomBytes(24).toString('hex');
      oauthClaims.set(claimCode, { sessionId: session.id, createdAt: Date.now() });

      const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
      const cookieFlags = isSecure
        ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/'
        : 'HttpOnly; SameSite=Lax; Path=/';
      res.setHeader('Set-Cookie', `dc_session=${encodeURIComponent(session.id)}; ${cookieFlags}`);

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html><html><body><script>
        if (window.opener) {
          window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS', provider: 'github', claimCode: ${JSON.stringify(claimCode)} }, '*');
          window.close();
        } else {
          window.location.href = '/';
        }
      </script><p>GitHub connected. You can close this window.</p></body></html>`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'GitHub OAuth failed.';
      res.status(500).send(`<p>${escapeHtml(msg)}</p>`);
    }
  };
  app.get(['/auth/github/callback', '/auth/github/callback/'], githubCallbackHandler);

  // Connect GitHub via Personal Access Token
  app.post('/api/integrations/github/token', async (req, res) => {
    try {
      const { token } = req.body as { token?: string };
      if (!token?.trim()) {
        res.status(400).json({ error: 'Please paste a GitHub Personal Access Token.' });
        return;
      }
      const ghProfile = await fetchGitHubProfile(token.trim());
      const session = getOrCreateSession(req, res);
      session.github = ghProfile;
      session.updatedAt = Date.now();
      integrationSessions.set(session.id, session);

      res.json({
        sessionToken: session.id,
        github: {
          connected: true,
          username: ghProfile.username,
          displayName: ghProfile.displayName,
          avatarUrl: ghProfile.avatarUrl,
          profileUrl: ghProfile.profileUrl,
        },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to verify GitHub token.';
      res.status(401).json({ error: msg });
    }
  });

  // itch.io OAuth URL
  app.get('/api/integrations/itchio/auth-url', (req, res) => {
    const clientId = process.env.ITCHIO_CLIENT_ID;
    const baseUrl = getAppBaseUrl(req);
    const redirectUri = `${baseUrl}/auth/itchio/callback`;

    if (!clientId) {
      res.status(400).json({
        error: 'itch.io OAuth is not configured yet. Add ITCHIO_CLIENT_ID in Settings > Secrets, or connect with your itch.io API Key below.',
        callbackUrl: redirectUri,
      });
      return;
    }

    const session = getOrCreateSession(req, res);
    const state = crypto.randomBytes(24).toString('hex');
    oauthStates.set(state, {
      sessionId: session.id,
      provider: 'itchio',
      redirectUri,
      createdAt: Date.now(),
    });

    const params = new URLSearchParams({
      client_id: clientId,
      scope: 'profile:me',
      response_type: 'token',
      redirect_uri: redirectUri,
      state,
    });
    res.json({ url: `https://itch.io/user/oauth?${params.toString()}` });
  });

  // itch.io OAuth Callback (extracts hash token and verifies server-side)
  const itchioCallbackHandler = (_req: express.Request, res: express.Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html><html><body><p>Completing itch.io connection...</p><script>
      (async function() {
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const queryParams = new URLSearchParams(window.location.search);
        const accessToken = hashParams.get('access_token') || queryParams.get('access_token');
        const state = hashParams.get('state') || queryParams.get('state');
        if (!accessToken || !state) {
          document.body.innerHTML = '<p>Missing itch.io authorization token or state.</p>';
          return;
        }
        const resp = await fetch('/api/integrations/itchio/oauth-complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessToken, state })
        });
        const data = await resp.json();
        if (resp.ok && data.claimCode) {
          if (window.opener) {
            window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS', provider: 'itchio', claimCode: data.claimCode }, '*');
            window.close();
          } else {
            window.location.href = '/';
          }
        } else {
          document.body.innerHTML = '<p>' + (data.error || 'itch.io connection failed.') + '</p>';
        }
      })();
    </script></body></html>`);
  };
  app.get(['/auth/itchio/callback', '/auth/itchio/callback/'], itchioCallbackHandler);

  app.post('/api/integrations/itchio/oauth-complete', async (req, res) => {
    try {
      const { accessToken, state } = req.body as { accessToken?: string; state?: string };
      if (!state || !accessToken) {
        res.status(400).json({ error: 'Invalid or expired itch.io OAuth state.' });
        return;
      }
      const stateData = oauthStates.get(state);
      if (!stateData || stateData.provider !== 'itchio') {
        res.status(400).json({ error: 'Invalid or expired itch.io OAuth state.' });
        return;
      }
      oauthStates.delete(state);

      const itchioProfile = await fetchItchioProfile(accessToken);
      const session = integrationSessions.get(stateData.sessionId) || {
        id: stateData.sessionId,
        updatedAt: Date.now(),
      };
      session.itchio = itchioProfile;
      session.updatedAt = Date.now();
      integrationSessions.set(session.id, session);

      const claimCode = crypto.randomBytes(24).toString('hex');
      oauthClaims.set(claimCode, { sessionId: session.id, createdAt: Date.now() });

      const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
      const cookieFlags = isSecure
        ? 'HttpOnly; Secure; SameSite=None; Partitioned; Path=/'
        : 'HttpOnly; SameSite=Lax; Path=/';
      res.setHeader('Set-Cookie', `dc_session=${encodeURIComponent(session.id)}; ${cookieFlags}`);

      res.json({ claimCode });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'itch.io OAuth verification failed.';
      res.status(400).json({ error: msg });
    }
  });

  // Connect itch.io via API Key
  app.post('/api/integrations/itchio/token', async (req, res) => {
    try {
      const { apiKey } = req.body as { apiKey?: string };
      if (!apiKey?.trim()) {
        res.status(400).json({ error: 'Please paste your itch.io API Key.' });
        return;
      }
      const itchioProfile = await fetchItchioProfile(apiKey.trim());
      const session = getOrCreateSession(req, res);
      session.itchio = itchioProfile;
      session.updatedAt = Date.now();
      integrationSessions.set(session.id, session);

      res.json({
        sessionToken: session.id,
        itchio: {
          connected: true,
          username: itchioProfile.username,
          displayName: itchioProfile.displayName,
          profileUrl: itchioProfile.profileUrl,
          games: itchioProfile.games,
        },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to verify itch.io API Key.';
      res.status(401).json({ error: msg });
    }
  });

  // Connect Uptodown Developer Profile
  app.post('/api/integrations/uptodown/connect', (req, res) => {
    try {
      const { developerName, organization, profileUrl } = req.body as {
        developerName?: string;
        organization?: string;
        profileUrl?: string;
      };
      if (!developerName?.trim()) {
        res.status(400).json({ error: 'Please enter your Uptodown developer name or handle.' });
        return;
      }

      let safeProfileUrl = 'https://en.uptodown.com/developers-zone';
      if (profileUrl?.trim()) {
        const trimmed = profileUrl.trim();
        if (/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)) {
          safeProfileUrl = trimmed;
        } else {
          res.status(400).json({ error: 'Please enter a valid http(s) Uptodown profile URL.' });
          return;
        }
      }

      const session = getOrCreateSession(req, res);
      session.uptodown = {
        developerName: developerName.trim(),
        organization: organization?.trim() || undefined,
        profileUrl: safeProfileUrl,
      };
      session.updatedAt = Date.now();
      integrationSessions.set(session.id, session);

      res.json({
        sessionToken: session.id,
        uptodown: {
          connected: true,
          ...session.uptodown,
        },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to connect Uptodown profile.';
      res.status(400).json({ error: msg });
    }
  });

  // Disconnect provider
  app.delete('/api/integrations/:provider', (req, res) => {
    const provider = req.params.provider;
    const sessionId = getSessionIdFromRequest(req);
    const session = sessionId ? integrationSessions.get(sessionId) : undefined;
    if (session) {
      if (provider === 'github') delete session.github;
      if (provider === 'itchio') delete session.itchio;
      if (provider === 'uptodown') delete session.uptodown;
      session.updatedAt = Date.now();
    }
    res.json({ ok: true });
  });

  // Download HTML5 ZIP bundle for itch.io upload
  app.get('/api/sites/:id/itchio-bundle.zip', async (req, res) => {
    try {
      const sites = readSites();
      const site = sites.find((s) => s.id === req.params.id);
      if (!site) {
        res.status(404).json({ error: 'Website not found.' });
        return;
      }
      const zipBuffer = await buildItchioZipBuffer(site);
      const safeSlug = sanitizeRepoName(site.fullDomain);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-itchio-html5.zip"`);
      res.send(zipBuffer);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to generate itch.io ZIP bundle.';
      res.status(500).json({ error: msg });
    }
  });

  // Publish website to GitHub + GitHub Pages
  app.post('/api/publish/github', async (req, res) => {
    try {
      const sessionId = getSessionIdFromRequest(req);
      const session = sessionId ? integrationSessions.get(sessionId) : undefined;
      if (!session?.github) {
        res.status(401).json({ error: 'Please connect your GitHub account first.' });
        return;
      }

      const { siteId, repoName, isPrivate, enablePages } = req.body as {
        siteId?: string;
        repoName?: string;
        isPrivate?: boolean;
        enablePages?: boolean;
      };

      const sites = readSites();
      const idx = sites.findIndex((s) => s.id === siteId);
      if (idx === -1) {
        res.status(404).json({ error: 'Generate or select a website before publishing.' });
        return;
      }

      const ghResult = await publishSiteToGitHub(sites[idx], session.github, {
        repoName,
        isPrivate,
        enablePages,
      });

      const updated: DomainSiteRecord = {
        ...sites[idx],
        externalPublish: {
          ...sites[idx].externalPublish,
          githubRepoUrl: ghResult.repoUrl,
          githubPagesUrl: isPrivate ? undefined : ghResult.pagesUrl,
          githubRepoName: ghResult.repoName,
          lastPublishedAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      };
      sites[idx] = updated;
      writeSites(sites);

      res.json({ domain: updated, github: ghResult });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to publish to GitHub.';
      res.status(500).json({ error: msg });
    }
  });

  // Publish / Prepare website for itch.io
  app.post('/api/publish/itchio', async (req, res) => {
    try {
      const sessionId = getSessionIdFromRequest(req);
      const session = sessionId ? integrationSessions.get(sessionId) : undefined;
      if (!session?.itchio) {
        res.status(401).json({ error: 'Please connect your itch.io account first.' });
        return;
      }

      const { siteId, projectSlug, gameId } = req.body as {
        siteId?: string;
        projectSlug?: string;
        gameId?: number;
      };

      const sites = readSites();
      const idx = sites.findIndex((s) => s.id === siteId);
      if (idx === -1) {
        res.status(404).json({ error: 'Generate or select a website before publishing.' });
        return;
      }

      const matchedGame = gameId
        ? session.itchio.games.find((g) => g.id === Number(gameId))
        : undefined;
      const cleanSlug = sanitizeRepoName(projectSlug || sites[idx].domainName);
      const itchioUrl =
        matchedGame?.url || `https://${session.itchio.username}.itch.io/${cleanSlug}`;

      const updated: DomainSiteRecord = {
        ...sites[idx],
        externalPublish: {
          ...sites[idx].externalPublish,
          itchioUrl,
          itchioGameId: matchedGame?.id,
          itchioSlug: cleanSlug,
          lastPublishedAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      };
      sites[idx] = updated;
      writeSites(sites);

      res.json({
        domain: updated,
        itchio: {
          itchioUrl,
          gameId: matchedGame?.id,
          slug: cleanSlug,
          bundleDownloadUrl: `/api/sites/${encodeURIComponent(updated.id)}/itchio-bundle.zip`,
          uploadPageUrl: matchedGame?.id
            ? `https://itch.io/game/edit/${matchedGame.id}`
            : 'https://itch.io/game/new',
          butlerTarget: `${session.itchio.username}/${cleanSlug}:html`,
        },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to prepare itch.io publish.';
      res.status(500).json({ error: msg });
    }
  });

  // Download Uptodown App/Web Distribution ZIP Bundle
  app.get('/api/sites/:id/uptodown-bundle.zip', async (req, res) => {
    try {
      const sites = readSites();
      const site = sites.find((s) => s.id === req.params.id);
      if (!site) {
        res.status(404).json({ error: 'Website not found.' });
        return;
      }

      const zip = new JSZip();
      const portableHtml = site.html.replace(/\/uploads\//g, './uploads/');
      zip.file('index.html', portableHtml);

      const uploadFiles = extractReferencedUploadFilenames(site.html);
      for (const diskFilename of uploadFiles) {
        const resolved = resolveUploadDiskPath(diskFilename);
        if (!resolved || !fs.existsSync(resolved)) continue;
        zip.file(`uploads/${diskFilename}`, fs.readFileSync(resolved));
      }

      const slug = sanitizeRepoName(site.domainName);
      const manifest = {
        name: site.title || site.fullDomain,
        short_name: site.domainName.slice(0, 16),
        description: site.summary,
        start_url: './index.html',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#2563eb',
      };
      zip.file('manifest.webmanifest', JSON.stringify(manifest, null, 2));

      const readme = [
        `Uptodown Developers Console Submission Package`,
        `==============================================`,
        `App Title: ${site.title || site.fullDomain}`,
        `Domain: ${site.fullDomain}`,
        `Suggested Package ID (for TWA/APK wrapper): com.domaincraft.${slug.replace(/[^a-z0-9]/g, '')}`,
        `Summary: ${site.summary}`,
        `Developers Console: https://en.uptodown.com/developers-zone`,
        ``,
        `Contents:`,
        `- index.html (self-contained web app)`,
        `- manifest.webmanifest (PWA manifest for Android TWA / Capacitor wrapping)`,
        `- uploads/ (all attached photos, videos, and files)`,
      ].join('\n');
      zip.file('README-UPTODOWN.txt', readme);

      const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}-uptodown-bundle.zip"`);
      res.send(zipBuffer);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to build Uptodown package.';
      res.status(500).json({ error: msg });
    }
  });

  // Publish / Prepare website for Uptodown Developers Zone
  app.post('/api/publish/uptodown', (req, res) => {
    try {
      const sessionId = getSessionIdFromRequest(req);
      const session = sessionId ? integrationSessions.get(sessionId) : undefined;
      if (!session?.uptodown) {
        res.status(401).json({ error: 'Please connect your Uptodown developer profile first.' });
        return;
      }

      const { siteId, appTitle, packageSlug } = req.body as {
        siteId?: string;
        appTitle?: string;
        packageSlug?: string;
      };

      const sites = readSites();
      const idx = sites.findIndex((s) => s.id === siteId);
      if (idx === -1) {
        res.status(404).json({ error: 'Generate or select a website before publishing.' });
        return;
      }

      const cleanSlug = sanitizeRepoName(packageSlug || sites[idx].domainName);
      const resolvedTitle = appTitle?.trim() || sites[idx].title || sites[idx].fullDomain;

      const updated: DomainSiteRecord = {
        ...sites[idx],
        externalPublish: {
          ...sites[idx].externalPublish,
          uptodownConsoleUrl: 'https://en.uptodown.com/developers-zone',
          uptodownAppTitle: resolvedTitle,
          uptodownPackageSlug: cleanSlug,
          lastPublishedAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      };
      sites[idx] = updated;
      writeSites(sites);

      res.json({
        domain: updated,
        uptodown: {
          consoleUrl: 'https://en.uptodown.com/developers-zone',
          bundleDownloadUrl: `/api/sites/${encodeURIComponent(updated.id)}/uptodown-bundle.zip`,
          appTitle: resolvedTitle,
          packageSlug: cleanSlug,
        },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to prepare Uptodown release.';
      res.status(500).json({ error: msg });
    }
  });

  // Publish to all connected platforms (GitHub + itch.io + optional Uptodown)
  app.post('/api/publish/both', async (req, res) => {
    try {
      const sessionId = getSessionIdFromRequest(req);
      const session = sessionId ? integrationSessions.get(sessionId) : undefined;
      if (!session?.github || !session?.itchio) {
        res.status(401).json({
          error: 'Connect both your GitHub and itch.io accounts in Settings to publish to both.',
        });
        return;
      }

      const {
        siteId,
        repoName,
        isPrivate,
        enablePages,
        projectSlug,
        gameId,
        uptodownAppTitle,
        uptodownPackageSlug,
      } = req.body as {
        siteId?: string;
        repoName?: string;
        isPrivate?: boolean;
        enablePages?: boolean;
        projectSlug?: string;
        gameId?: number;
        uptodownAppTitle?: string;
        uptodownPackageSlug?: string;
      };

      const sites = readSites();
      const idx = sites.findIndex((s) => s.id === siteId);
      if (idx === -1) {
        res.status(404).json({ error: 'Generate or select a website before publishing.' });
        return;
      }

      const ghResult = await publishSiteToGitHub(sites[idx], session.github, {
        repoName,
        isPrivate,
        enablePages,
      });

      const matchedGame = gameId
        ? session.itchio.games.find((g) => g.id === Number(gameId))
        : undefined;
      const cleanSlug = sanitizeRepoName(projectSlug || sites[idx].domainName);
      const itchioUrl =
        matchedGame?.url || `https://${session.itchio.username}.itch.io/${cleanSlug}`;

      const uptodownSlug = sanitizeRepoName(uptodownPackageSlug || sites[idx].domainName);
      const uptodownTitle =
        uptodownAppTitle?.trim() || sites[idx].title || sites[idx].fullDomain;

      const updated: DomainSiteRecord = {
        ...sites[idx],
        externalPublish: {
          ...sites[idx].externalPublish,
          githubRepoUrl: ghResult.repoUrl,
          githubPagesUrl: isPrivate ? undefined : ghResult.pagesUrl,
          githubRepoName: ghResult.repoName,
          itchioUrl,
          itchioGameId: matchedGame?.id,
          itchioSlug: cleanSlug,
          ...(session.uptodown
            ? {
                uptodownConsoleUrl: 'https://en.uptodown.com/developers-zone',
                uptodownAppTitle: uptodownTitle,
                uptodownPackageSlug: uptodownSlug,
              }
            : {}),
          lastPublishedAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      };
      sites[idx] = updated;
      writeSites(sites);

      res.json({
        domain: updated,
        github: ghResult,
        itchio: {
          itchioUrl,
          gameId: matchedGame?.id,
          slug: cleanSlug,
          bundleDownloadUrl: `/api/sites/${encodeURIComponent(updated.id)}/itchio-bundle.zip`,
          uploadPageUrl: matchedGame?.id
            ? `https://itch.io/game/edit/${matchedGame.id}`
            : 'https://itch.io/game/new',
          butlerTarget: `${session.itchio.username}/${cleanSlug}:html`,
        },
        uptodown: session.uptodown
          ? {
              consoleUrl: 'https://en.uptodown.com/developers-zone',
              bundleDownloadUrl: `/api/sites/${encodeURIComponent(updated.id)}/uptodown-bundle.zip`,
              appTitle: uptodownTitle,
              packageSlug: uptodownSlug,
            }
          : undefined,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to publish to platforms.';
      res.status(500).json({ error: msg });
    }
  });

  // --- Managed Website Server & Database Inspection APIs ---
  app.get('/api/domains/:id/server', (req, res) => {
    const sites = readSites();
    const site = sites.find((s) => s.id === req.params.id);
    if (!site) {
      res.status(404).json({ error: 'Domain site not found.' });
      return;
    }
    const submissions = readSubmissions()
      .filter((s) => s.siteId === site.id || s.fullDomain === site.fullDomain)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const collectionsStore = readCollections();
    const collections = collectionsStore[site.fullDomain] || {};

    res.json({
      fullDomain: site.fullDomain,
      hitCount: site.hitCount || 0,
      lastVisitedAt: site.lastVisitedAt,
      submissions,
      collections,
    });
  });

  app.delete('/api/domains/:id/submissions/:subId', (req, res) => {
    const submissions = readSubmissions();
    const next = submissions.filter((s) => s.id !== req.params.subId);
    writeSubmissions(next);
    res.json({ ok: true });
  });

  app.delete('/api/domains/:id/collections/:collection/:itemId', (req, res) => {
    const sites = readSites();
    const site = sites.find((s) => s.id === req.params.id);
    if (!site) {
      res.status(404).json({ error: 'Domain site not found.' });
      return;
    }
    const col = sanitizeCollectionName(req.params.collection);
    const store = readCollections();
    if (store[site.fullDomain]?.[col]) {
      store[site.fullDomain][col] = store[site.fullDomain][col].filter(
        (item) => item.id !== req.params.itemId
      );
      writeCollections(store);
    }
    res.json({ ok: true });
  });

  app.delete('/api/domains/:id/collections/:collection', (req, res) => {
    const sites = readSites();
    const site = sites.find((s) => s.id === req.params.id);
    if (!site) {
      res.status(404).json({ error: 'Domain site not found.' });
      return;
    }
    const col = sanitizeCollectionName(req.params.collection);
    const store = readCollections();
    if (store[site.fullDomain]) {
      delete store[site.fullDomain][col];
      writeCollections(store);
    }
    res.json({ ok: true });
  });

  // --- Per-Domain Live Server API Endpoints (Form Submissions, Collections DB, Web Manifest) ---
  app.get('/s/:fullDomain/manifest.webmanifest', (req, res) => {
    const requested = req.params.fullDomain.toLowerCase().trim();
    const sites = readSites();
    const site = sites.find((s) => s.fullDomain.toLowerCase() === requested);
    if (!site) {
      res.status(404).json({ error: 'Site not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/manifest+json');
    res.json({
      name: site.title || site.fullDomain,
      short_name: site.domainName.slice(0, 16),
      description: site.summary,
      start_url: `/s/${encodeURIComponent(site.fullDomain)}`,
      display: 'standalone',
      background_color: '#ffffff',
      theme_color: '#2563eb',
    });
  });

  app.post(
    '/s/:fullDomain/api/submit',
    express.urlencoded({ extended: true }),
    (req, res) => {
      const requested = req.params.fullDomain.toLowerCase().trim();
      const sites = readSites();
      const site = sites.find((s) => s.fullDomain.toLowerCase() === requested);
      if (!site) {
        res.status(404).json({ error: 'Domain not registered.' });
        return;
      }

      const rawBody =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const formName =
        typeof rawBody.formName === 'string' && rawBody.formName.trim()
          ? rawBody.formName.trim().slice(0, 80)
          : 'contact';

      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawBody)) {
        if (k === 'formName') continue;
        if (v !== undefined && v !== null) {
          fields[String(k).slice(0, 64)] = String(v).slice(0, 4000);
        }
      }

      const submission: SiteSubmissionRecord = {
        id: crypto.randomUUID(),
        siteId: site.id,
        fullDomain: site.fullDomain,
        formName,
        fields,
        createdAt: new Date().toISOString(),
      };

      const submissions = readSubmissions();
      submissions.unshift(submission);
      writeSubmissions(submissions);

      res.json({ ok: true, id: submission.id, receivedAt: submission.createdAt });
    }
  );

  app.get('/s/:fullDomain/api/data/:collection', (req, res) => {
    const requested = req.params.fullDomain.toLowerCase().trim();
    const sites = readSites();
    const site = sites.find((s) => s.fullDomain.toLowerCase() === requested);
    if (!site) {
      res.status(404).json({ error: 'Domain not registered.' });
      return;
    }
    const col = sanitizeCollectionName(req.params.collection);
    const store = readCollections();
    const items = store[site.fullDomain]?.[col] || [];
    res.json({ collection: col, items });
  });

  app.post('/s/:fullDomain/api/data/:collection', (req, res) => {
    const requested = req.params.fullDomain.toLowerCase().trim();
    const sites = readSites();
    const site = sites.find((s) => s.fullDomain.toLowerCase() === requested);
    if (!site) {
      res.status(404).json({ error: 'Domain not registered.' });
      return;
    }
    const col = sanitizeCollectionName(req.params.collection);
    const payload =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : { value: req.body };

    const now = new Date().toISOString();
    const item: SiteCollectionItemRecord = {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      data: payload,
    };

    const store = readCollections();
    if (!store[site.fullDomain]) store[site.fullDomain] = {};
    if (!store[site.fullDomain][col]) store[site.fullDomain][col] = [];
    store[site.fullDomain][col].unshift(item);
    writeCollections(store);

    res.status(201).json({ ok: true, item });
  });

  app.patch('/s/:fullDomain/api/data/:collection/:itemId', (req, res) => {
    const requested = req.params.fullDomain.toLowerCase().trim();
    const sites = readSites();
    const site = sites.find((s) => s.fullDomain.toLowerCase() === requested);
    if (!site) {
      res.status(404).json({ error: 'Domain not registered.' });
      return;
    }
    const col = sanitizeCollectionName(req.params.collection);
    const store = readCollections();
    const list = store[site.fullDomain]?.[col] || [];
    const idx = list.findIndex((i) => i.id === req.params.itemId);
    if (idx === -1) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }
    const patchData =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : {};
    list[idx] = {
      ...list[idx],
      data: { ...list[idx].data, ...patchData },
      updatedAt: new Date().toISOString(),
    };
    writeCollections(store);
    res.json({ ok: true, item: list[idx] });
  });

  app.delete('/s/:fullDomain/api/data/:collection/:itemId', (req, res) => {
    const requested = req.params.fullDomain.toLowerCase().trim();
    const sites = readSites();
    const site = sites.find((s) => s.fullDomain.toLowerCase() === requested);
    if (!site) {
      res.status(404).json({ error: 'Domain not registered.' });
      return;
    }
    const col = sanitizeCollectionName(req.params.collection);
    const store = readCollections();
    const list = store[site.fullDomain]?.[col] || [];
    const next = list.filter((i) => i.id !== req.params.itemId);
    if (store[site.fullDomain]) {
      store[site.fullDomain][col] = next;
      writeCollections(store);
    }
    res.json({ ok: true });
  });

  // Managed Gemini AI endpoint for generated websites (no API key in browser)
  app.post('/s/:fullDomain/api/ai', async (req, res) => {
    try {
      const requested = req.params.fullDomain.toLowerCase().trim();
      const sites = readSites();
      const site = sites.find((s) => s.fullDomain.toLowerCase() === requested);
      if (!site) {
        res.status(404).json({ error: 'Domain not registered.' });
        return;
      }

      const { message, history = [] } = req.body as {
        message?: string;
        history?: Array<{ role?: string; text?: string }>;
      };

      if (!message || typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ error: 'Please enter a message.' });
        return;
      }

      const ai = getGenAIClient();

      const aiGate = await screenWithGeminiPolicyGate(ai, {
        surface: 'site-ai',
        fullDomain: site.fullDomain,
        prompt: message.trim().slice(0, 2000),
      });
      if (!aiGate.allowed) {
        res.status(403).json({
          error: formatSafetyBlockError(aiGate),
          blocked: true,
          category: aiGate.category,
        });
        return;
      }

      const safeHistory = Array.isArray(history)
        ? history
            .filter(
              (h) =>
                (h.role === 'user' || h.role === 'model') &&
                typeof h.text === 'string' &&
                h.text.trim().length > 0
            )
            .slice(-10)
            .map((h) => `${h.role === 'user' ? 'Visitor' : 'Assistant'}: ${h.text!.slice(0, 1200)}`)
        : [];

      const promptWithContext = [
        safeHistory.length > 0 ? `Recent conversation:\n${safeHistory.join('\n')}` : '',
        `Visitor message: ${message.trim().slice(0, 2000)}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const { response, usedModel } = await generateContentWithFallback(ai, {
        primaryModel: 'gemini-4-hydrogen',
        contents: promptWithContext,
        thinkingDepth: 'MINIMAL',
        config: {
          safetySettings: STRICT_SAFETY_SETTINGS,
          systemInstruction: `${ACCOUNT_SAFETY_SYSTEM_POLICY}\n\nYou are the helpful, concise on-site AI assistant for "${site.title}" (${site.fullDomain}). Website summary: ${site.summary}. Main sections: ${site.sections.join(', ')}. Answer visitor questions accurately in 1-3 clear paragraphs based on the brand and domain context.`,
        },
      });

      const blockReason = response.promptFeedback?.blockReason;
      const finishReason = response.candidates?.[0]?.finishReason;
      if (blockReason || finishReason === 'SAFETY' || finishReason === 'PROHIBITED_CONTENT') {
        res.status(403).json({
          error:
            'Blocked (Google AI Studio Policy): This message was blocked by safety filters.',
          blocked: true,
        });
        return;
      }

      res.json({ reply: (response.text ?? '').trim(), usedModel });
    } catch (error) {
      const friendly = extractFriendlyGeminiError(error);
      res.status(friendly.status).json({
        error: friendly.message,
        retryable: friendly.retryable,
      });
    }
  });

  // Live hosted route for any free custom domain! e.g. /s/mystudio.ai
  app.get('/s/:fullDomain', (req, res) => {
    const requested = req.params.fullDomain.toLowerCase().trim();
    const safeRequested = escapeHtml(requested);
    const sites = readSites();
    const siteIndex = sites.findIndex((s) => s.fullDomain.toLowerCase() === requested);

    if (siteIndex === -1) {
      res
        .status(404)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeRequested} — Available Custom Domain</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #fafafa; color: #111827; display: flex; min-height: 100vh; align-items: center; justify-content: center; margin: 0; padding: 24px; }
    .card { max-width: 460px; background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 32px; }
    h1 { font-size: 20px; margin: 0 0 8px; }
    p { color: #4b5563; font-size: 14px; line-height: 1.6; margin: 0 0 20px; }
    a { display: inline-block; background: #2563eb; color: #fff; text-decoration: none; padding: 10px 16px; border-radius: 8px; font-size: 14px; font-weight: 500; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeRequested} is available for free</h1>
    <p>No website has been published on this custom domain yet. Open DomainCraft to generate and publish a site here instantly.</p>
    <a href="/">Return to DomainCraft</a>
  </div>
</body>
</html>`);
      return;
    }

    const site = sites[siteIndex];
    sites[siteIndex] = {
      ...site,
      hitCount: (site.hitCount || 0) + 1,
      lastVisitedAt: new Date().toISOString(),
    };
    writeSites(sites);

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(site.html);
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const httpServer = http.createServer(app);

  // Vite dev middleware vs static production serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
        allowedHosts: true,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`DomainCraft server running on http://localhost:${PORT}`);
  });
}

startServer();
