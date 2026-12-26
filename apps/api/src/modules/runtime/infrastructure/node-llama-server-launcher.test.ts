import fs from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import type { LaunchedLlamaServer } from '../application/llama-server-ports.js';
import { createNodeLlamaServerLauncher } from './node-llama-server-launcher.js';

const KEEP_RUNNING = 'setTimeout(() => {}, 60_000);';

describe('node llama-server launcher', () => {
  const dataRoot = useTemporaryDataRoot();
  let logPath: string;

  function launchNode(script: string): {
    readonly server: LaunchedLlamaServer;
    readonly exited: Promise<number | null>;
  } {
    const server = createNodeLlamaServerLauncher({ logFilePath: logPath }).launch(process.execPath, ['-e', script]);
    const exited = new Promise<number | null>((resolve) => server.onExit(resolve));
    onTestFinished(async () => {
      server.forceKill();
      await exited;
    });

    return { exited, server };
  }

  function readLog(): string {
    return fs.readFileSync(logPath, 'utf8');
  }

  beforeEach(() => {
    logPath = path.join(dataRoot(), 'logs', 'llm-server.log');
  });

  it("writes the child's stdout and stderr into one log file, whose folder it creates, and reports the exit code", async () => {
    const { exited, server } = launchNode(
      "console.log('загрузка модели'); console.error('warming up'); console.log('ready'); process.exitCode = 3;",
    );

    expect(server).toMatchObject({ logError: null, pid: expect.any(Number) });
    await expect(exited).resolves.toBe(3);
    expect(readLog()).toBe('загрузка модели\nwarming up\nready\n');
  });

  it('starts each launch with an empty log file', async () => {
    await launchNode("console.log('первая модель, длинная строка')").exited;

    await launchNode("console.log('вторая')").exited;

    expect(readLog()).toBe('вторая\n');
  });

  it('starts an empty log while the previous server still holds it, and a late line of that server damages nothing', async () => {
    const goOnPath = path.join(dataRoot(), 'go-on');
    const previous = launchNode(
      `console.log('прежний сервер, длинная строка');
      const timer = setInterval(() => {
        if (require('node:fs').existsSync(${JSON.stringify(goOnPath)})) {
          clearInterval(timer);
          console.log('поздняя строка');
        }
      }, 20);`,
    );
    await expect.poll(readLog).toBe('прежний сервер, длинная строка\n');

    await launchNode("console.log('новый сервер')").exited;
    expect(readLog()).toBe('новый сервер\n');

    fs.writeFileSync(goOnPath, '');
    await previous.exited;
    expect(readLog()).toBe('новый сервер\nпоздняя строка\n');
  });

  it.each([
    ['a folder stands in its place', () => fs.mkdirSync(logPath, { recursive: true }), 'EISDIR'],
    [
      'another program lets nobody write to it',
      () => {
        fs.mkdirSync(path.dirname(logPath));
        fs.writeFileSync(logPath, 'прошлый запуск\n');
        const { openSync } = fs;
        vi.spyOn(fs, 'openSync').mockImplementation((file, ...rest) => {
          if (file === logPath) {
            throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
          }

          return openSync(file, ...rest);
        });
      },
      'EBUSY',
    ],
  ])('starts the server without a log when %s, and says why', async (_case, blockLog, code) => {
    blockLog();
    onTestFinished(() => {
      vi.restoreAllMocks();
    });

    const { exited, server } = launchNode("console.log('в никуда'); process.exitCode = 3;");

    expect(server.logError).toMatchObject({ cause: { code }, name: 'RuntimeLogNotWrittenError' });
    await expect(exited).resolves.toBe(3);
  });

  it('keeps no descriptor of the log open, neither after a launch nor after one that throws with its reason', async () => {
    const openSync = vi.spyOn(fs, 'openSync');
    onTestFinished(() => openSync.mockRestore());

    const { exited } = launchNode('');
    expect(() => launchNode('a\0b')).toThrow('must be a string without null bytes');

    const descriptors = openSync.mock.results.map(({ value }) => Number(value));
    expect(descriptors).toHaveLength(2);
    for (const descriptor of descriptors) {
      expect(() => fs.fstatSync(descriptor)).toThrow('EBADF');
    }
    await exited;
  });

  it('ends a running server that is asked to terminate, with no exit code', async () => {
    const { exited, server } = launchNode(KEEP_RUNNING);

    server.terminate();

    await expect(exited).resolves.toBeNull();
  });

  it('ends a running server that is force-killed', async () => {
    const { exited, server } = launchNode(KEEP_RUNNING);

    server.forceKill();

    await expect(exited).resolves.toBeNull();
  });

  it('reports a binary it cannot start through the error listener, not by throwing, and gives it no PID', async () => {
    const launcher = createNodeLlamaServerLauncher({ logFilePath: logPath });
    const server = launcher.launch(path.join(dataRoot(), 'нет', 'llama-server'), []);
    const onError = vi.fn<(error: Error) => void>();
    server.onError(onError);

    expect(server.pid).toBeNull();
    await expect.poll(() => onError.mock.calls).toEqual([[expect.objectContaining({ code: 'ENOENT' })]]);
  });
});
