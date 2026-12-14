import fs from 'fs';
import path from 'path';

export type BuildJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface JobAttachmentSnapshot {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  url: string;
  kind: 'image' | 'video' | 'file';
  diskFilename: string;
}

export interface BuildJobRecord {
  id: string;
  siteId?: string;
  domainName: string;
  tld: string;
  fullDomain: string;
  prompt: string;
  attachmentNames: string[];
  attachmentIds: string[];
  attachments?: JobAttachmentSnapshot[];
  geminiModel: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
  thinkingDepth: 'LOW' | 'HIGH' | 'XHIGH';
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

const MAX_STORED_JOBS = 40;

export function createJobStore(jobsFilePath: string) {
  if (!fs.existsSync(jobsFilePath)) {
    fs.mkdirSync(path.dirname(jobsFilePath), { recursive: true });
    fs.writeFileSync(jobsFilePath, '[]', 'utf-8');
  }

  function readJobs(): BuildJobRecord[] {
    try {
      const raw = fs.readFileSync(jobsFilePath, 'utf-8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as BuildJobRecord[]) : [];
    } catch {
      return [];
    }
  }

  function writeJobs(jobs: BuildJobRecord[]): void {
    const trimmed = jobs.slice(0, MAX_STORED_JOBS);
    const tmpFile = `${jobsFilePath}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(trimmed, null, 2), 'utf-8');
    fs.renameSync(tmpFile, jobsFilePath);
  }

  function getJob(id: string): BuildJobRecord | undefined {
    return readJobs().find((j) => j.id === id);
  }

  function createJob(job: BuildJobRecord): BuildJobRecord {
    const jobs = readJobs();
    jobs.unshift(job);
    writeJobs(jobs);
    return job;
  }

  function updateJob(
    id: string,
    patch: Partial<BuildJobRecord>
  ): BuildJobRecord | undefined {
    const jobs = readJobs();
    const idx = jobs.findIndex((j) => j.id === id);
    if (idx === -1) return undefined;
    const updated: BuildJobRecord = {
      ...jobs[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    jobs[idx] = updated;
    writeJobs(jobs);
    return updated;
  }

  function listJobs(): BuildJobRecord[] {
    return readJobs().sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  function deleteJob(id: string): boolean {
    const jobs = readJobs();
    const next = jobs.filter((j) => j.id !== id);
    if (next.length === jobs.length) return false;
    writeJobs(next);
    return true;
  }

  return {
    getJob,
    createJob,
    updateJob,
    listJobs,
    deleteJob,
  };
}
