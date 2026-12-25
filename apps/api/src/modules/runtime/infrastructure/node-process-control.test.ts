import { describe, expect, it, onTestFinished } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createNodeLlamaServerLauncher } from './node-llama-server-launcher.js';
import { createNodeProcessControl } from './node-process-control.js';

const PID_NO_SYSTEM_ASSIGNS = 2_147_483_647;

describe('node process control', () => {
  it('sees a running process as alive and ends it, so an adopted llama-server can be stopped', async () => {
    const { lines, logger } = createCapturingLogger();
    const control = createNodeProcessControl({ logger });
    const launched = createNodeLlamaServerLauncher().launch(
      process.execPath,
      ['-e', 'setTimeout(() => {}, 60_000);'],
      () => undefined,
    );
    onTestFinished(() => launched.forceKill());
    const exited = new Promise<void>((resolve) => launched.onExit(() => resolve()));
    const { pid } = launched;

    if (pid === null) {
      throw new Error('The test process did not start.');
    }

    expect(control.isAlive(pid)).toBe(true);
    await control.kill(pid);
    await exited;

    expect(control.isAlive(pid)).toBe(false);
    expect(lines).toEqual([]);
  });

  it('sees a process that does not exist as gone, and kills nothing for it', async () => {
    const { lines, logger } = createCapturingLogger();
    const control = createNodeProcessControl({ logger });

    expect(control.isAlive(PID_NO_SYSTEM_ASSIGNS)).toBe(false);
    await expect(control.kill(PID_NO_SYSTEM_ASSIGNS)).resolves.toBeUndefined();
    expect(lines).toEqual([]);
  });
});
