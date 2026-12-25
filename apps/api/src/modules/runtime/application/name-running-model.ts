import { findListedModelName } from './find-listed-model-name.js';
import type { ScannedModelSummary } from './model-scanner.js';
import type { RuntimeProcess } from './runtime-process.js';

export function nameRunningModel(
  models: readonly ScannedModelSummary[],
  runtimeProcess: Pick<RuntimeProcess, 'getState' | 'renameModel'>,
): void {
  const { model, modelPath } = runtimeProcess.getState();
  const listedName = modelPath === null ? null : findListedModelName(models, modelPath);

  if (modelPath !== null && listedName !== null && listedName !== model) {
    runtimeProcess.renameModel(modelPath, listedName);
  }
}
