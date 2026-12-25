import fs from 'node:fs';
import path from 'node:path';

import type { RuntimeOverviewResponse, RuntimeStartCommand } from '@immersion/contracts/runtime';

import { DEFAULT_RUNTIME_CONTEXT_SIZE } from '../domain/runtime-config-defaults.js';
import { findListedModelName } from './find-listed-model-name.js';
import { type GetRuntimeOverviewDependencies, getRuntimeOverview } from './get-runtime-overview.js';
import {
  RuntimeBinaryMissingError,
  RuntimeModelNotFoundError,
  RuntimeProjectorNotFoundError,
} from './runtime-errors.js';
import type { LaunchContextSource } from './runtime-ports.js';
import type { RuntimeProcess } from './runtime-process.js';

export interface StartRuntimeDependencies extends GetRuntimeOverviewDependencies {
  readonly launchContext: LaunchContextSource;
  readonly runtimeProcess: Pick<RuntimeProcess, 'getEngineInfo' | 'getState' | 'renameModel' | 'start'>;
}

async function resolveLaunchModelName(modelPath: string, dependencies: StartRuntimeDependencies): Promise<string> {
  const { models } = await dependencies.modelScanner.scan(dependencies.runtimeConfig.read().modelsDirs);

  return findListedModelName(models, modelPath) ?? path.basename(modelPath);
}

function resolveLaunchContextSize(modelName: string, launchContext: LaunchContextSource): number {
  const contextSize = launchContext.contextSizeForModel(modelName);

  return contextSize > 0 ? contextSize : DEFAULT_RUNTIME_CONTEXT_SIZE;
}

export async function startRuntime(
  command: RuntimeStartCommand,
  dependencies: StartRuntimeDependencies,
): Promise<RuntimeOverviewResponse> {
  if (!fs.existsSync(command.modelPath)) {
    throw new RuntimeModelNotFoundError(command.modelPath);
  }

  if (command.mmprojPath && !fs.existsSync(command.mmprojPath)) {
    throw new RuntimeProjectorNotFoundError(command.mmprojPath);
  }

  if (!dependencies.runtimeProcess.getEngineInfo().found) {
    throw new RuntimeBinaryMissingError();
  }

  const modelName = await resolveLaunchModelName(command.modelPath, dependencies);
  const contextSize = command.contextSize ?? resolveLaunchContextSize(modelName, dependencies.launchContext);

  await dependencies.runtimeProcess.start({ ...command, contextSize, modelName });

  return getRuntimeOverview(dependencies);
}
