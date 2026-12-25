import type { ProviderConnectionResponse } from '@immersion/contracts/providers';

import { resolveProviderTarget } from '../domain/provider-usability.js';
import { findBuiltinServer } from './find-builtin-server.js';
import { requestProviderModels } from './request-provider-models.js';
import type { TestProviderConnectionDependencies } from './test-provider-connection-dependencies.js';

export async function testProviderConnection(
  dependencies: TestProviderConnectionDependencies,
): Promise<ProviderConnectionResponse> {
  const settings = dependencies.providerSettings.read();
  const target = resolveProviderTarget(settings, await findBuiltinServer(settings, dependencies.runtimeEndpoint));

  return requestProviderModels({ activeProvider: settings.activeProvider, mode: settings.mode }, target, dependencies);
}
