import type { CommandRunner } from '../../../platform/process/command-runner.js';
import type { ProcessIdentityProbe } from '../application/llama-server-ports.js';
import { buildProcessIdentityQuery } from './process-identity-query.js';

const PROBE_TIMEOUT_MS = 10_000;

export interface ProcessIdentityProbeDependencies {
  readonly commandRunner: CommandRunner;
  readonly platform: NodeJS.Platform;
}

export function createProcessIdentityProbe({
  commandRunner,
  platform,
}: ProcessIdentityProbeDependencies): ProcessIdentityProbe {
  return {
    async read(pid, { signal }) {
      const { args, command, input, readIdentity } = buildProcessIdentityQuery(pid, platform);

      return readIdentity(await commandRunner(command, args, { input, signal, timeoutMs: PROBE_TIMEOUT_MS }));
    },
  };
}
