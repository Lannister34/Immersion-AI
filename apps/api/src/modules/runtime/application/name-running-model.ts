import { isDeepStrictEqual } from 'node:util';

import { findListedModelName } from './find-listed-model-name.js';
import type { ScannedModelSummary } from './model-scanner.js';
import type { RuntimeConfigStore } from './runtime-config-store.js';
import type { RuntimeProcess } from './runtime-process.js';

export interface FinishedModelScan {
  readonly models: readonly ScannedModelSummary[];
  readonly modelsDirs: readonly string[];
}

export interface NameRunningModelDependencies {
  readonly runtimeConfig: Pick<RuntimeConfigStore, 'read'>;
  readonly runtimeProcess: Pick<RuntimeProcess, 'getState' | 'renameModel'>;
}

export function nameRunningModel(
  { models, modelsDirs }: FinishedModelScan,
  { runtimeConfig, runtimeProcess }: NameRunningModelDependencies,
): void {
  const { model, modelPath } = runtimeProcess.getState();
  const listedName = modelPath === null ? null : findListedModelName(models, modelPath);

  if (modelPath === null || listedName === null || listedName === model) {
    return;
  }

  if (isDeepStrictEqual(runtimeConfig.read().modelsDirs, modelsDirs)) {
    runtimeProcess.renameModel(modelPath, listedName);
  }
}
