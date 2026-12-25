import path from 'node:path';

import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import type { LaunchedLlamaServer, LlamaServerOutputListener } from '../application/llama-server-ports.js';
import { createNodeLlamaServerLauncher } from './node-llama-server-launcher.js';

const KEEP_RUNNING = 'setTimeout(() => {}, 60_000);';

describe('node llama-server launcher', () => {
  const dataRoot = useTemporaryDataRoot();

  function launchNode(
    script: string,
    onOutputLine: LlamaServerOutputListener = () => undefined,
    executablePath = process.execPath,
  ): { readonly server: LaunchedLlamaServer; readonly exited: Promise<number | null> } {
    const server = createNodeLlamaServerLauncher().launch(executablePath, ['-e', script], onOutputLine);
    onTestFinished(() => server.forceKill());

    return { exited: new Promise((resolve) => server.onExit(resolve)), server };
  }

  it('hands over each printed line with its stream, without blank ones, and the exit code', async () => {
    const lines: Record<string, string[]> = { stderr: [], stdout: [] };
    const { exited, server } = launchNode(
      "console.log('загрузка модели'); console.log(''); console.log('ready'); console.error('warming up'); process.exitCode = 3;",
      (stream, line) => lines[stream]?.push(line),
    );

    expect(server.pid).toEqual(expect.any(Number));
    expect(server.hasExited()).toBe(false);
    await expect(exited).resolves.toBe(3);
    expect(server.hasExited()).toBe(true);
    await expect.poll(() => lines).toEqual({ stderr: ['warming up'], stdout: ['загрузка модели', 'ready'] });
  });

  it('ends a running server that is asked to terminate, with no exit code', async () => {
    const { exited, server } = launchNode(KEEP_RUNNING);

    server.terminate();

    await expect(exited).resolves.toBeNull();
    expect(server.hasExited()).toBe(true);
  });

  it('ends a running server that is force-killed', async () => {
    const { exited, server } = launchNode(KEEP_RUNNING);

    server.forceKill();

    await expect(exited).resolves.toBeNull();
    expect(server.hasExited()).toBe(true);
  });

  it('reports a binary it cannot start through the error listener, not by throwing, and gives it no PID', async () => {
    const { server } = launchNode('', undefined, path.join(dataRoot(), 'нет', 'llama-server'));
    const onError = vi.fn<(error: Error) => void>();
    server.onError(onError);

    expect(server.pid).toBeNull();
    await expect.poll(() => onError.mock.calls).toEqual([[expect.objectContaining({ code: 'ENOENT' })]]);
  });
});
