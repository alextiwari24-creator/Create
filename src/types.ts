export type AttachmentKind = 'image' | 'video' | 'file';

export type GeminiModelId = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
export type GeminiThinkingDepth = 'LOW' | 'HIGH' | 'XHIGH';

export interface GeminiIdeaSuggestion {
  label: string;
  prompt: string;
}

export interface UploadedAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  url: string;
  kind: AttachmentKind;
}

export interface SiteRevision {
  id: string;
  prompt: string;
  attachmentNames: string[];
  summary: string;
  modelUsed?: string;
  fallbackUsed?: boolean;
  createdAt: string;
}

export interface SiteIntegrationsMetadata {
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

export interface DomainSite {
  id: string;
  domainName: string;
  tld: string;
  fullDomain: string;
  title: string;
  summary: string;
  html: string;
  sections: string[];
  palette: string[];
  revisions: SiteRevision[];
  attachments: UploadedAttachment[];
  published: boolean;
  hitCount?: number;
  lastVisitedAt?: string;
  externalPublish?: SiteIntegrationsMetadata;
  createdAt: string;
  updatedAt: string;
}

export interface StarterPreset {
  id: string;
  domainName: string;
  tld: string;
  title: string;
  category: string;
  description: string;
  imageUrl: string;
  prompt: string;
}

export interface GitHubAccountInfo {
  connected: boolean;
  username?: string;
  displayName?: string;
  avatarUrl?: string;
  profileUrl?: string;
}

export interface ItchioGameInfo {
  id: number;
  title: string;
  url: string;
  shortText?: string;
  type?: string;
}

export interface ItchioAccountInfo {
  connected: boolean;
  username?: string;
  displayName?: string;
  profileUrl?: string;
  games: ItchioGameInfo[];
}

export interface UptodownAccountInfo {
  connected: boolean;
  developerName?: string;
  profileUrl?: string;
  organization?: string;
}

export interface IntegrationsStatus {
  github: GitHubAccountInfo;
  itchio: ItchioAccountInfo;
  uptodown: UptodownAccountInfo;
  oauthConfigured: {
    github: boolean;
    itchio: boolean;
  };
  callbackUrls: {
    github: string;
    itchio: string;
  };
}

export interface SiteSubmissionRecord {
  id: string;
  siteId: string;
  fullDomain: string;
  formName: string;
  fields: Record<string, string>;
  createdAt: string;
}

export interface SiteCollectionItem {
  id: string;
  createdAt: string;
  updatedAt: string;
  data: Record<string, unknown>;
}

export interface SiteServerState {
  fullDomain: string;
  hitCount: number;
  lastVisitedAt?: string;
  submissions: SiteSubmissionRecord[];
  collections: Record<string, SiteCollectionItem[]>;
}

export type BuildJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface BuildJob {
  id: string;
  siteId?: string;
  domainName: string;
  tld: string;
  fullDomain: string;
  prompt: string;
  attachmentNames: string[];
  attachmentIds: string[];
  geminiModel: GeminiModelId;
  thinkingDepth: GeminiThinkingDepth;
  enableSiteGeminiAi: boolean;
  status: BuildJobStatus;
  stage: string;
  usedModel?: string;
  fallbackUsed?: boolean;
  resultSiteId?: string;
  error?: string;
  blocked?: boolean;
  retryable?: boolean;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}
