import type { ProviderConfigView, ProviderDefinition } from '@immersion/contracts/providers';

import type { ProviderFormValues } from './provider-form';

function catalogDefault(definition: ProviderDefinition | undefined, key: string): string {
  return definition?.fields.find((field) => field.key === key)?.defaultValue ?? '';
}

export function toProviderFormValues(
  config: ProviderConfigView | undefined,
  definition: ProviderDefinition | undefined,
): ProviderFormValues {
  return {
    clearApiKey: false,
    model: config?.model ?? catalogDefault(definition, 'model'),
    newApiKey: '',
    url: config?.url ?? catalogDefault(definition, 'url'),
  };
}
