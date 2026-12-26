import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import type { CommandRunner } from '../../../platform/process/command-runner.js';
import { nodeCommandRunner } from '../../../platform/process/node-command-runner.js';
import { launchIdleProcess } from '../../../test-support/launch-idle-process.js';
import { PID_NO_SYSTEM_ASSIGNS } from '../../../test-support/pid-no-system-assigns.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { createNodeLlamaServerLauncher } from './node-llama-server-launcher.js';
import { createNodeProcessControl } from './node-process-control.js';

function taskkillAnswering(exitCode: number, stderr = '') {
  return vi.fn<CommandRunner>().mockResolvedValue({ exitCode, stderr, stdout: '' });
}

describe('node process control', () => {
  const dataRoot = useTemporaryDataRoot();

  function launchProcess() {
    return launchIdleProcess(createNodeLlamaServerLauncher({ logFilePath: path.join(dataRoot(), 'llm-server.log') }));
  }

  it('sees a running process as alive and ends it, so an adopted llama-server can be stopped', async () => {
    const control = createNodeProcessControl({ commandRunner: nodeCommandRunner, platform: process.platform });
    const { exited, pid } = launchProcess();

    expect(control.isAlive(pid)).toBe(true);
    await control.kill(pid);
    await exited;

    expect(control.isAlive(pid)).toBe(false);
  });

  it('ends a process by a signal off Windows, running no command', async () => {
    const commandRunner = taskkillAnswering(0);
    const { exited, pid } = launchProcess();

    await createNodeProcessControl({ commandRunner, platform: 'linux' }).kill(pid);
    await exited;

    expect(commandRunner).not.toHaveBeenCalled();
  });

  it('sees a process that does not exist as gone, and kills nothing for it', async () => {
    const commandRunner = taskkillAnswering(0);
    const control = createNodeProcessControl({ commandRunner, platform: 'win32' });

    expect(control.isAlive(PID_NO_SYSTEM_ASSIGNS)).toBe(false);
    await expect(control.kill(PID_NO_SYSTEM_ASSIGNS)).resolves.toBeUndefined();
    expect(commandRunner).not.toHaveBeenCalled();
  });

  it('asks taskkill for that one process, never for its tree, and gives it 10 seconds', async () => {
    const commandRunner = taskkillAnswering(0);

    await createNodeProcessControl({ commandRunner, platform: 'win32' }).kill(process.pid);

    expect(commandRunner.mock.calls).toEqual([
      ['taskkill', ['/PID', String(process.pid), '/F'], expect.objectContaining({ input: '', timeoutMs: 10_000 })],
    ]);
  });

  it('treats taskkill exit 128 as already gone', async () => {
    const control = createNodeProcessControl({ commandRunner: taskkillAnswering(128), platform: 'win32' });

    await expect(control.kill(process.pid)).resolves.toBeUndefined();
  });

  it('reports a taskkill that was refused as a failed kill, with what taskkill said about it', async () => {
    const commandRunner = taskkillAnswering(1, 'Ошибка: Отказано в доступе.\r\n');
    const control = createNodeProcessControl({ commandRunner, platform: 'win32' });

    await expect(control.kill(process.pid)).rejects.toThrow('taskkill exited with code 1: Ошибка: Отказано в доступе.');
  });
});
