import type { ProviderApiKind } from '@immersion/contracts/providers';

type BuildAuthHeaders = (apiKey: string | null) => Record<string, string>;

const ANTHROPIC_API_VERSION = '2023-06-01';

const buildBearerHeaders: BuildAuthHeaders = (apiKey) => (apiKey ? { Authorization: `Bearer ${apiKey}` } : {});

export const providerAuthHeaders: Readonly<Record<ProviderApiKind, BuildAuthHeaders>> = {
  anthropic: (apiKey) => ({
    ...(apiKey ? { 'x-api-key': apiKey } : {}),
    'anthropic-version': ANTHROPIC_API_VERSION,
  }),
  'openai-cloud': buildBearerHeaders,
  'openai-compatible': buildBearerHeaders,
};
