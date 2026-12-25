import { type RuntimeLogsResponse, RuntimeLogsResponseSchema } from '@immersion/contracts/runtime';

import type { RuntimeProcess } from './runtime-process.js';

export interface GetRuntimeLogsDependencies {
  readonly runtimeProcess: Pick<RuntimeProcess, 'getLogs' | 'getState'>;
}

export async function getRuntimeLogs({ runtimeProcess }: GetRuntimeLogsDependencies): Promise<RuntimeLogsResponse> {
  return RuntimeLogsResponseSchema.parse({
    lines: await runtimeProcess.getLogs(),
    status: runtimeProcess.getState().status,
  });
}
