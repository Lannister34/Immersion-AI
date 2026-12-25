import type { ProviderConnectionResponse, ProviderSettingsSnapshot } from '@immersion/contracts/providers';
import type { FastifyPluginAsync } from 'fastify';

import type { LogPort } from '../../platform/logging/log-port.js';
import type { HttpFetch } from '../../platform/outbound-http/http-fetch.js';
import type { UserSettingsDocument } from '../settings/index.js';
import { resolveGenerationProviderEndpoint } from './application/generation-provider.js';
import { getActiveProviderStatus } from './application/get-active-provider-status.js';
import { getProviderSettings } from './application/get-provider-settings.js';
import type { RuntimeEndpointPort } from './application/runtime-endpoint-port.js';
import { testProviderConnection } from './application/test-provider-connection.js';
import type { ActiveProviderStatus, GenerationProviderEndpoint } from './domain/provider-usability.js';
import { ProviderSettingsRepository } from './infrastructure/provider-settings-repository.js';
import { createProvidersRoutes, type ProvidersRoutesDependencies } from './interface/http/routes.js';

export interface ProvidersModuleDependencies {
  readonly settingsDocument: UserSettingsDocument;
  readonly httpFetch: HttpFetch;
  readonly logger: LogPort;
  readonly runtimeEndpoint: RuntimeEndpointPort;
}

export interface ProvidersModule {
  readonly routes: FastifyPluginAsync;
  getActiveProviderStatus(): Promise<ActiveProviderStatus>;
  getProviderSettings(): Promise<ProviderSettingsSnapshot>;
  resolveGenerationProviderEndpoint(): Promise<GenerationProviderEndpoint>;
  testConnection(): Promise<ProviderConnectionResponse>;
}

export function createProvidersModule({
  httpFetch,
  logger,
  runtimeEndpoint,
  settingsDocument,
}: ProvidersModuleDependencies): ProvidersModule {
  const dependencies: ProvidersRoutesDependencies = {
    httpFetch,
    providerSettings: new ProviderSettingsRepository({ document: settingsDocument, logger }),
    runtimeEndpoint,
  };

  return {
    routes: createProvidersRoutes(dependencies),
    getActiveProviderStatus: () => getActiveProviderStatus(dependencies),
    getProviderSettings: () => getProviderSettings(dependencies),
    resolveGenerationProviderEndpoint: () => resolveGenerationProviderEndpoint(dependencies),
    testConnection: () => testProviderConnection(dependencies),
  };
}
