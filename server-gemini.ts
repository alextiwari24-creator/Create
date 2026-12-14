import { GoogleGenAI, GenerateContentResponse, ThinkingLevel } from '@google/genai';

export type SupportedGeminiModel = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

export interface GeminiErrorDetails {
  status: number;
  message: string;
  retryable: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRawErrorText(err: unknown): string {
  if (err instanceof Error) {
    return err.message || String(err);
  }
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

function getErrorStatusCode(err: unknown): number | undefined {
  if (err && typeof err === 'object') {
    const anyErr = err as { status?: unknown; code?: unknown; error?: { code?: unknown } };
    if (typeof anyErr.status === 'number') return anyErr.status;
    if (typeof anyErr.code === 'number') return anyErr.code;
    if (anyErr.error && typeof anyErr.error.code === 'number') return anyErr.error.code;
  }
  const text = getRawErrorText(err);
  const codeMatch = text.match(/"code"\s*:\s*(\d{3})/);
  if (codeMatch) {
    return Number(codeMatch[1]);
  }
  return undefined;
}

export function isKeyOrAuthError(err: unknown): boolean {
  const text = getRawErrorText(err);
  const code = getErrorStatusCode(err);
  return (
    code === 401 ||
    /GEMINI_API_KEY|API_KEY_INVALID|PERMISSION_DENIED|API key not valid/i.test(text)
  );
}

export function isSafetySdkError(err: unknown): boolean {
  const text = getRawErrorText(err);
  return /\b(PROHIBITED_CONTENT|HARM_CATEGORY|SAFETY)\b/i.test(text);
}

export function isTransientGeminiError(err: unknown): boolean {
  if (isKeyOrAuthError(err)) return false;
  const code = getErrorStatusCode(err);
  if (code === 503 || code === 429 || code === 500 || code === 502 || code === 504) {
    return true;
  }
  const text = getRawErrorText(err);
  return /(UNAVAILABLE|high demand|overloaded|try again later|RESOURCE_EXHAUSTED|rate limit|ECONNRESET|ETIMEDOUT|ENOTFOUND|fetch failed|network error|socket hang up|temporarily unavailable)/i.test(
    text
  );
}

export function extractFriendlyGeminiError(err: unknown): GeminiErrorDetails {
  const raw = getRawErrorText(err);
  const code = getErrorStatusCode(err);

  if (/GEMINI_API_KEY is not configured/i.test(raw) || /API_KEY_INVALID/i.test(raw) || /PERMISSION_DENIED/i.test(raw)) {
    return {
      status: code === 403 ? 403 : 400,
      message:
        'Please check your Gemini API key in Settings > Secrets and try again.',
      retryable: false,
    };
  }

  // Try to unwrap embedded JSON like: {"error":{"code":503,"message":"...","status":"UNAVAILABLE"}}
  let parsedMessage = '';
  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
        message?: string;
      };
      parsedMessage = parsed.error?.message || parsed.message || '';
    } catch {
      // Ignore partial JSON
    }
  }

  if (code === 503 || /UNAVAILABLE|high demand|overloaded/i.test(raw)) {
    return {
      status: 503,
      message:
        'Gemini is temporarily experiencing high demand. Please click Retry or switch to Gemini 3.1 Flash Lite.',
      retryable: true,
    };
  }

  if (code === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(raw)) {
    return {
      status: 429,
      message:
        'Gemini rate limit reached temporarily. Wait a few seconds and retry, or switch models.',
      retryable: true,
    };
  }

  if (code === 500 || code === 502 || code === 504 || /ECONNRESET|ETIMEDOUT|fetch failed/i.test(raw)) {
    return {
      status: 503,
      message:
        'Temporary connection spike while contacting Gemini. Please retry in a moment.',
      retryable: true,
    };
  }

  return {
    status: code && code >= 400 && code < 600 ? code : 500,
    message: parsedMessage || raw || 'Gemini request failed.',
    retryable: isTransientGeminiError(err),
  };
}

export function parseGeminiJson<T>(rawText: string | undefined): T {
  let cleaned = (rawText ?? '').trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  return JSON.parse(cleaned || '{}') as T;
}

export async function generateContentWithFallback(
  ai: GoogleGenAI,
  options: {
    primaryModel: SupportedGeminiModel;
    contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'];
    config?: Record<string, unknown>;
    thinkingDepth?: 'MINIMAL' | 'LOW' | 'HIGH' | 'XHIGH';
    allowFallback?: boolean;
  }
): Promise<{
  response: GenerateContentResponse;
  usedModel: SupportedGeminiModel;
  fallbackUsed: boolean;
}> {
  const primary = options.primaryModel;
  const secondary: SupportedGeminiModel =
    primary === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

  const candidates: Array<{ model: SupportedGeminiModel; isFallback: boolean }> = [
    { model: primary, isFallback: false },
  ];
  if (options.allowFallback !== false) {
    candidates.push({ model: secondary, isFallback: true });
  }

  let lastError: unknown;

  for (const candidate of candidates) {
    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const nextConfig: Record<string, unknown> = { ...(options.config || {}) };

        // Adapt thinkingConfig cleanly per model capability so fallback never triggers a 400 error
        if (options.thinkingDepth) {
          if (candidate.model === 'gemini-4-hydrogen') {
            const level =
              options.thinkingDepth === 'LOW' || options.thinkingDepth === 'MINIMAL'
                ? ThinkingLevel.LOW
                : options.thinkingDepth === 'XHIGH'
                  ? ThinkingLevel.XHIGH
                  : ThinkingLevel.HIGH;
            nextConfig.thinkingConfig = { thinkingLevel: level };
          } else {
            // gemini-3.1-flash-lite supports MINIMAL / LOW / MEDIUM / HIGH (not XHIGH)
            const level =
              options.thinkingDepth === 'MINIMAL'
                ? ThinkingLevel.MINIMAL
                : options.thinkingDepth === 'LOW'
                  ? ThinkingLevel.LOW
                  : ThinkingLevel.HIGH;
            nextConfig.thinkingConfig = { thinkingLevel: level };
          }
        } else {
          delete nextConfig.thinkingConfig;
        }

        const response = await ai.models.generateContent({
          model: candidate.model,
          contents: options.contents,
          config: nextConfig as Parameters<GoogleGenAI['models']['generateContent']>[0]['config'],
        });

        return {
          response,
          usedModel: candidate.model,
          fallbackUsed: candidate.isFallback,
        };
      } catch (err) {
        lastError = err;
        if (!isTransientGeminiError(err)) {
          throw err;
        }
        // Fast exponential backoff with jitter before retrying or falling back
        if (attempt < maxAttempts) {
          const delayMs = 350 * attempt + Math.floor(Math.random() * 150);
          await sleep(delayMs);
        }
      }
    }
    // Minimal pause before switching to fallback model
    if (!candidate.isFallback && candidates.length > 1) {
      await sleep(150);
    }
  }

  throw lastError;
}
