import type { ProviderConnectionResponse, ProviderType } from '@immersion/contracts/providers';

import { getProviderApiKind, isProviderApiKeyRequired } from '../domain/provider-catalog.js';
import { normalizeProviderBaseUrl, resolveProviderApiUrl } from '../domain/provider-url.js';
import { fetchProviderModels, type ProviderModelsFetchDependencies } from './fetch-provider-models.js';
import { type ConnectionSubject, createErrorResponse } from './provider-connection-response.js';

export interface ProviderModelsRequest {
  readonly apiKey: string | null;
  readonly provider: ProviderType;
  readonly url: string;
}

export async function requestProviderModels(
  { apiKey, provider, url }: ProviderModelsRequest,
  dependencies: ProviderModelsFetchDependencies,
): Promise<ProviderConnectionResponse> {
  const subject: ConnectionSubject = { activeProvider: provider, mode: 'external' };
  const baseUrl = normalizeProviderBaseUrl(url);

  if (baseUrl === null) {
    return createErrorResponse(
      subject,
      'provider_url_invalid',
      'URL внешнего API должен быть абсолютным HTTP(S)-адресом.',
      null,
    );
  }

  const endpoint = resolveProviderApiUrl(baseUrl, 'models');

  if (!apiKey && isProviderApiKeyRequired(provider)) {
    return createErrorResponse(
      subject,
      'provider_api_key_missing',
      'API-ключ провайдера не задан — список моделей запросить не у кого.',
      endpoint,
    );
  }

  return fetchProviderModels(subject, endpoint, getProviderApiKind(provider), apiKey, dependencies);
}
