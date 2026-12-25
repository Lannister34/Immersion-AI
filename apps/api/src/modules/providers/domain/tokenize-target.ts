import type { ActiveProviderStatus } from './provider-usability.js';

export interface TokenizeTarget {
  readonly baseUrl: string;
  readonly model: string;
}

export function tokenizeTargetFor({ mode, usability }: ActiveProviderStatus): TokenizeTarget | null {
  return mode === 'builtin' && usability.ok
    ? { baseUrl: usability.endpoint.baseUrl, model: usability.endpoint.model }
    : null;
}
