import type { ZodType } from 'zod';

import { fetchJson } from '../../../../platform/outbound-http/fetch-json.js';
import type { HttpFetch } from '../../../../platform/outbound-http/http-fetch.js';
import { KoboldTokenCountPayloadSchema } from './kobold-token-count-payload-schema.js';
import { LlamaTokenizePayloadSchema } from './llama-tokenize-payload-schema.js';

const TOKENIZE_TIMEOUT_MS = 2000;

export type TokenizeDialectKind = 'kobold' | 'llama';

export interface TokenizeRequest {
  readonly baseUrl: string;
  readonly httpFetch: HttpFetch;
  readonly signal: AbortSignal;
  readonly text: string;
}

export type TokenizeDialect = (request: TokenizeRequest) => Promise<number | null>;

function postJson<T>(
  { baseUrl, httpFetch, signal }: TokenizeRequest,
  path: string,
  body: Record<string, string>,
  schema: ZodType<T>,
): Promise<T | null> {
  return fetchJson(
    httpFetch,
    `${baseUrl}${path}`,
    {
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
      signal,
      timeoutMs: TOKENIZE_TIMEOUT_MS,
    },
    schema,
  );
}

export const TOKENIZE_DIALECTS: Record<TokenizeDialectKind, TokenizeDialect> = {
  kobold: async (request) => {
    const payload = await postJson(
      request,
      '/api/extra/tokencount',
      { prompt: request.text },
      KoboldTokenCountPayloadSchema,
    );

    return payload === null ? null : Math.floor(payload.value);
  },
  llama: async (request) => {
    const payload = await postJson(request, '/tokenize', { content: request.text }, LlamaTokenizePayloadSchema);

    return payload === null ? null : payload.tokens.length;
  },
};
