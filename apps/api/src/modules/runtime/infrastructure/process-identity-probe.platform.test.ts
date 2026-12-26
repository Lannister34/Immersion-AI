import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { nodeCommandRunner } from '../../../platform/process/node-command-runner.js';
import { launchIdleProcess } from '../../../test-support/launch-idle-process.js';
import { PID_NO_SYSTEM_ASSIGNS } from '../../../test-support/pid-no-system-assigns.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { findProcessMismatch } from '../domain/process-identity.js';
import { createNodeLlamaServerLauncher } from './node-llama-server-launcher.js';
import { createProcessIdentityProbe } from './process-identity-probe.js';

const PROBE_RUN_TIMEOUT_MS = 60_000;

const probe = createProcessIdentityProbe({ commandRunner: nodeCommandRunner, platform: process.platform });

function readIdentity(pid: number) {
  return probe.read(pid, { signal: new AbortController().signal });
}

describe('process identity probe against the operating system', () => {
  const dataRoot = useTemporaryDataRoot();

  it(
    'names the path a child was launched by and the same start time on every read',
    async () => {
      const launcher = createNodeLlamaServerLauncher({ logFilePath: path.join(dataRoot(), 'llm-server.log') });
      const { pid } = launchIdleProcess(launcher, { extraArgs: ['Модель 14B.gguf'] });

      const first = await readIdentity(pid);
      const second = await readIdentity(pid);

      if (first === null || second === null) {
        throw new Error('The operating system did not describe the test process.');
      }

      const expected = { executablePath: process.execPath, startTime: first.startTime };
      expect(findProcessMismatch(second, expected, process.platform)).toBeNull();
      expect(
        findProcessMismatch(second, { ...expected, executablePath: `${process.execPath}-old` }, process.platform),
      ).toBe('another-executable');
    },
    PROBE_RUN_TIMEOUT_MS,
  );

  it(
    'knows no process under a pid the system never assigns',
    async () => {
      await expect(readIdentity(PID_NO_SYSTEM_ASSIGNS)).resolves.toBeNull();
    },
    PROBE_RUN_TIMEOUT_MS,
  );
});
