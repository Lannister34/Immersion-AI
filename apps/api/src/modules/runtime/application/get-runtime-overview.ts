import {
  type RuntimeModelSummary,
  type RuntimeOverviewResponse,
  RuntimeOverviewResponseSchema,
} from '@immersion/contracts/runtime';

import { isScannedModelFile } from './is-scanned-model-file.js';
import type { ScannedModelSummary } from './model-scanner.js';
import type { RuntimeProcess } from './runtime-process.js';
import { type ScanConfiguredModelsDependencies, scanConfiguredModels } from './scan-configured-models.js';

export interface GetRuntimeOverviewDependencies extends ScanConfiguredModelsDependencies {
  readonly runtimeProcess: Pick<RuntimeProcess, 'getEngineInfo' | 'getState'>;
}

function markActiveModel(models: ScannedModelSummary[], activeModelPath: string | null): RuntimeModelSummary[] {
  return models.map(({ reachablePaths, ...model }) => ({
    ...model,
    isActive: activeModelPath !== null && isScannedModelFile({ reachablePaths }, activeModelPath),
  }));
}

export async function getRuntimeOverview(
  dependencies: GetRuntimeOverviewDependencies,
): Promise<RuntimeOverviewResponse> {
  const engine = dependencies.runtimeProcess.getEngineInfo();
  const serverStatus = dependencies.runtimeProcess.getState();
  const { config, scan } = await scanConfiguredModels(dependencies);

  return RuntimeOverviewResponseSchema.parse({
    engine,
    serverStatus,
    serverConfig: config,
    models: markActiveModel(scan.models, serverStatus.modelPath),
    modelsDirsStatus: scan.directories,
  });
}
