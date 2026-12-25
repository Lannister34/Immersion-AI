import type { RuntimeConfigCommand, RuntimeOverviewResponse } from '@immersion/contracts/runtime';

import { type GetRuntimeOverviewDependencies, getRuntimeOverview } from './get-runtime-overview.js';
import type { ModelScanner } from './model-scanner.js';
import type { RuntimeConfigStore } from './runtime-config-store.js';

export interface UpdateRuntimeConfigDependencies extends GetRuntimeOverviewDependencies {
  readonly modelScanner: Pick<ModelScanner, 'invalidate' | 'scan'>;
  readonly runtimeConfig: Pick<RuntimeConfigStore, 'merge' | 'read'>;
}

export async function updateRuntimeConfig(
  command: RuntimeConfigCommand,
  dependencies: UpdateRuntimeConfigDependencies,
): Promise<RuntimeOverviewResponse> {
  const { contextSize: _contextSizeComesFromThePreset, ...launchSettings } = command;

  await dependencies.runtimeConfig.merge(launchSettings);
  dependencies.modelScanner.invalidate();

  return getRuntimeOverview(dependencies);
}
