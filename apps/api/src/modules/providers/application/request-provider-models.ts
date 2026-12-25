import type { ProviderConnectionIssueCode, ProviderConnectionResponse } from '@immersion/contracts/providers';

import { resolveProviderApiUrl } from '../domain/provider-url.js';
import type { ProviderTargetIssue, ProviderTargetResult } from '../domain/provider-usability.js';
import { fetchProviderModels, type ProviderModelsFetchDependencies } from './fetch-provider-models.js';
import { type ConnectionSubject, createErrorResponse } from './provider-connection-response.js';
import { describeProviderConnectionIssue } from './provider-issue-messages.js';

const connectionIssueCodes: Record<ProviderTargetIssue, ProviderConnectionIssueCode> = {
  api_key_missing: 'provider_api_key_missing',
  builtin_not_running: 'builtin_runtime_not_running',
  url_invalid: 'provider_url_invalid',
  url_login_unsupported: 'provider_url_login_unsupported',
  url_missing: 'provider_url_missing',
};

export async function requestProviderModels(
  subject: ConnectionSubject,
  result: ProviderTargetResult,
  dependencies: ProviderModelsFetchDependencies,
): Promise<ProviderConnectionResponse> {
  if (!result.ok) {
    return createErrorResponse(
      subject,
      connectionIssueCodes[result.issue],
      describeProviderConnectionIssue(result.issue),
      result.baseUrl === null ? null : resolveProviderApiUrl(result.baseUrl, 'models'),
    );
  }

  const { apiKey, apiKind, baseUrl } = result.target;

  return fetchProviderModels(subject, resolveProviderApiUrl(baseUrl, 'models'), apiKind, apiKey, dependencies);
}
