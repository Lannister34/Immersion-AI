import type { ProviderSettings } from '../domain/provider-settings.js';
import type { RunningBuiltinServer } from '../domain/provider-usability.js';
import type { RuntimeEndpointPort } from './runtime-endpoint-port.js';

export async function findBuiltinServer(
  { mode }: Pick<ProviderSettings, 'mode'>,
  runtimeEndpoint: RuntimeEndpointPort,
): Promise<RunningBuiltinServer | null> {
  return mode === 'builtin' ? runtimeEndpoint.getRunningEndpoint() : null;
}
