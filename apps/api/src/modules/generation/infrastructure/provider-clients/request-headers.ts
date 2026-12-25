import type { ProviderApiKind } from '@immersion/contracts/providers';

import { providerAuthHeaders } from '../../../providers/index.js';

export function buildProviderRequestHeaders(apiKind: ProviderApiKind, apiKey: string | null): Record<string, string> {
  return {
    ...providerAuthHeaders[apiKind](apiKey),
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
}
