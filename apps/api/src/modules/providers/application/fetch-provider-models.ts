import type { ProviderApiKind, ProviderConnectionResponse } from '@immersion/contracts/providers';

import { fetchFailureCodeOf } from '../../../platform/outbound-http/fetch-failure-code.js';
import {
  fetchRefusingRedirects,
  RedirectRefusedError,
} from '../../../platform/outbound-http/fetch-refusing-redirects.js';
import type { HttpFetch } from '../../../platform/outbound-http/http-fetch.js';
import { providerAuthHeaders } from '../domain/provider-auth-headers.js';
import { type ConnectionSubject, createErrorResponse, createOkResponse } from './provider-connection-response.js';
import { ProviderModelsPayloadSchema } from './provider-models-payload-schema.js';

function describeFetchFailure(error: unknown): string {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return 'Провайдер не ответил вовремя.';
  }

  const code = fetchFailureCodeOf(error);

  return code === null ? 'Провайдер недоступен.' : `Провайдер недоступен (${code}).`;
}

export interface ProviderModelsFetchDependencies {
  readonly httpFetch: HttpFetch;
  readonly timeoutMs?: number;
}

export async function fetchProviderModels(
  subject: ConnectionSubject,
  endpoint: string,
  apiKind: ProviderApiKind,
  apiKey: string | null,
  dependencies: ProviderModelsFetchDependencies,
): Promise<ProviderConnectionResponse> {
  let response: Response;

  try {
    response = await fetchRefusingRedirects(dependencies.httpFetch, endpoint, {
      headers: { ...providerAuthHeaders[apiKind](apiKey), Accept: 'application/json' },
      signal: AbortSignal.timeout(dependencies.timeoutMs ?? 5000),
    });
  } catch (error) {
    if (error instanceof RedirectRefusedError) {
      return createErrorResponse(subject, 'provider_http_error', error.message, endpoint);
    }

    return createErrorResponse(subject, 'provider_unreachable', describeFetchFailure(error), endpoint);
  }

  if (!response.ok) {
    return createErrorResponse(subject, 'provider_http_error', `Provider returned HTTP ${response.status}.`, endpoint);
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    return createErrorResponse(subject, 'provider_invalid_response', 'Provider returned invalid JSON.', endpoint);
  }

  const parsedPayload = ProviderModelsPayloadSchema.safeParse(payload);

  if (!parsedPayload.success) {
    return createErrorResponse(
      subject,
      'provider_invalid_response',
      'Provider models response does not match the OpenAI-compatible contract.',
      endpoint,
    );
  }

  return createOkResponse(
    subject,
    endpoint,
    parsedPayload.data.data.map((model) => ({ id: model.id })),
  );
}
