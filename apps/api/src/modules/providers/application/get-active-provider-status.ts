import { type ActiveProviderStatus, resolveActiveProviderStatus } from '../domain/provider-usability.js';
import { findBuiltinServer } from './find-builtin-server.js';
import type { GetProviderSettingsDependencies } from './get-provider-settings.js';
import type { RuntimeEndpointPort } from './runtime-endpoint-port.js';

export interface ActiveProviderStatusDependencies extends GetProviderSettingsDependencies {
  readonly runtimeEndpoint: RuntimeEndpointPort;
}

export async function getActiveProviderStatus({
  providerSettings,
  runtimeEndpoint,
}: ActiveProviderStatusDependencies): Promise<ActiveProviderStatus> {
  const settings = providerSettings.read();

  return resolveActiveProviderStatus(settings, await findBuiltinServer(settings, runtimeEndpoint));
}
