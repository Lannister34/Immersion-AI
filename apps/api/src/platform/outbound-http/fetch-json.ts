import type { ZodType } from 'zod';

import { fetchRefusingRedirects } from './fetch-refusing-redirects.js';
import type { HttpFetch } from './http-fetch.js';

export interface FetchJsonInit extends Omit<RequestInit, 'redirect' | 'signal'> {
  readonly timeoutMs: number;
}

export async function fetchJson<T>(
  httpFetch: HttpFetch,
  url: string,
  { timeoutMs, ...init }: FetchJsonInit,
  schema: ZodType<T>,
): Promise<T | null> {
  const response = await fetchRefusingRedirects(httpFetch, url, { ...init, signal: AbortSignal.timeout(timeoutMs) });

  if (!response.ok) {
    await Promise.allSettled([response.body?.cancel()]);
    return null;
  }

  const parsed = schema.safeParse(await response.json());

  return parsed.success ? parsed.data : null;
}
