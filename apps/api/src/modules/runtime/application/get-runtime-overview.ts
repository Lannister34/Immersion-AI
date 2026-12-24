import {
  type RuntimeModelSummary,
  type RuntimeOverviewResponse,
  RuntimeOverviewResponseSchema,
} from '@immersion/contracts/runtime';

import { isScannedModelFile } from './is-scanned-model-file.js';
import type { ModelScanner, ScannedModelSummary } from './model-scanner.js';
import type { RuntimeConfigStore } from './runtime-config-store.js';
import type { RuntimeProcess } from './runtime-process.js';

export interface GetRuntimeOverviewDependencies {
  readonly modelScanner: Pick<ModelScanner, 'scan'>;
  readonly runtimeConfig: Pick<RuntimeConfigStore, 'read'>;
  readonly runtimeProcess: Pick<RuntimeProcess, 'getEngineInfo' | 'getState'>;
}

function markActiveModel(models: ScannedModelSummary[], activeModelPath: string | null): RuntimeModelSummary[] {
  return models.map(({ reachablePaths, ...model }) => ({
    ...model,
    isActive: activeModelPath !== null && isScannedModelFile({ reachablePaths }, activeModelPath),
  }));
}

export async function getRuntimeOverview({
  modelScanner,
  runtimeConfig,
  runtimeProcess,
}: GetRuntimeOverviewDependencies): Promise<RuntimeOverviewResponse> {
  const engine = runtimeProcess.getEngineInfo();
  const serverStatus = runtimeProcess.getState();
  const serverConfig = runtimeConfig.read();
  const scan = await modelScanner.scan(serverConfig.modelsDirs);

  return RuntimeOverviewResponseSchema.parse({
    engine,
    serverStatus,
    serverConfig,
    models: markActiveModel(scan.models, serverStatus.modelPath),
    modelsDirsStatus: scan.directories,
  });
}
