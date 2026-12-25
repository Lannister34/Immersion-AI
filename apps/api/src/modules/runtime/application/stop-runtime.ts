import type { RuntimeOverviewResponse } from '@immersion/contracts/runtime';

import type { SerialQueue } from '../../../platform/concurrency/serial-queue.js';
import { type GetRuntimeOverviewDependencies, getRuntimeOverview } from './get-runtime-overview.js';
import type { RuntimeProcess } from './runtime-process.js';

export interface StopRuntimeDependencies extends GetRuntimeOverviewDependencies {
  readonly lifecycle: SerialQueue;
  readonly runtimeProcess: Pick<RuntimeProcess, 'getEngineInfo' | 'getState' | 'renameModel' | 'stop'>;
}

export async function stopRuntime(dependencies: StopRuntimeDependencies): Promise<RuntimeOverviewResponse> {
  await dependencies.runtimeProcess.stop(dependencies.lifecycle);

  return getRuntimeOverview(dependencies);
}
