import { llamaServerUrl } from '../domain/llama-server-address.js';
import type { RuntimeProcess } from './runtime-process.js';

export interface RunningRuntimeEndpoint {
  baseUrl: string;
  contextSize: number | null;
  model: string | null;
  visionProjectorPath: string | null;
}

export interface GetRunningRuntimeEndpointDependencies {
  readonly runtimeProcess: Pick<RuntimeProcess, 'getState' | 'getVisionProjectorPath'>;
}

export async function getRunningRuntimeEndpoint({
  runtimeProcess,
}: GetRunningRuntimeEndpointDependencies): Promise<RunningRuntimeEndpoint | null> {
  const state = runtimeProcess.getState();

  if (state.status !== 'running') {
    return null;
  }

  return {
    baseUrl: llamaServerUrl(state.port),
    contextSize: state.launchConfig?.contextSize ?? null,
    model: state.model,
    visionProjectorPath: runtimeProcess.getVisionProjectorPath(),
  };
}
