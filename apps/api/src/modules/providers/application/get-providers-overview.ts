import { type ProvidersOverviewResponse, ProvidersOverviewResponseSchema } from '@immersion/contracts/providers';

import { providerDefinitions } from '../domain/provider-catalog.js';
import type { GetProviderSettingsDependencies } from './get-provider-settings.js';

export async function getProvidersOverview(
  dependencies: GetProviderSettingsDependencies,
): Promise<ProvidersOverviewResponse> {
  const settings = dependencies.providerSettings.read();

  return ProvidersOverviewResponseSchema.parse({
    backendMode: settings.mode,
    activeProvider: settings.activeProvider,
    availableProviders: providerDefinitions,
    providerConfigs: providerDefinitions.map((definition) => {
      const { apiKey, model, url } = settings.providerConfigs[definition.type];
      const storedValues: Readonly<Record<string, string | null>> = { apiKey, model, url };

      return {
        provider: definition.type,
        fields: definition.fields.map((field) => {
          const storedValue = storedValues[field.key] ?? null;
          const value = storedValue !== null && storedValue.length > 0 ? storedValue : null;

          return {
            key: field.key,
            type: field.type,
            hasValue: value !== null,
            value: field.type === 'password' ? null : value,
          };
        }),
      };
    }),
  });
}
