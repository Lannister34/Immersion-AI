import type { RuntimeOverviewResponse } from '@immersion/contracts/runtime';

export interface RuntimeLaunchFacts {
  contextSize: number | null;
  gpuLayers: number | null;
  port: number;
}

export function toRuntimeLaunchFacts({
  serverConfig,
  serverStatus,
}: Pick<RuntimeOverviewResponse, 'serverConfig' | 'serverStatus'>): RuntimeLaunchFacts {
  if (serverStatus.status !== 'running' && serverStatus.status !== 'starting') {
    return { contextSize: null, gpuLayers: serverConfig.gpuLayers, port: serverConfig.port };
  }

  return {
    contextSize: serverStatus.launchConfig?.contextSize ?? null,
    gpuLayers: serverStatus.launchConfig?.gpuLayers ?? null,
    port: serverStatus.port,
  };
}
