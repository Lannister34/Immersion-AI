import { webConfig } from '../config/web-config';
import { type ApiClient, createApiClient } from './api-client';
import { reloadIntoLogin } from './reload-into-login';
import { DEFAULT_REQUEST_TIMEOUT_MS } from './request-timeouts';

export const apiClient: ApiClient = createApiClient({
  apiOrigin: webConfig.apiOrigin,
  defaultTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
  fetch: (input, init) => fetch(input, init),
  onSessionEnded: reloadIntoLogin,
});
