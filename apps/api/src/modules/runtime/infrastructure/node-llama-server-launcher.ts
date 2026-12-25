import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import type { LlamaServerLauncher } from '../application/llama-server-ports.js';
import { RuntimeLogNotWrittenError } from '../application/runtime-errors.js';

const { O_APPEND, O_CREAT, O_TRUNC, O_WRONLY } = fs.constants;
const EMPTY_THEN_APPEND = O_WRONLY | O_CREAT | O_TRUNC | O_APPEND;

export interface NodeLlamaServerLauncherOptions {
  readonly logFilePath: string;
}

interface OpenedLog {
  readonly descriptor: number | null;
  readonly error: RuntimeLogNotWrittenError | null;
}

function openLog(filePath: string): OpenedLog {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });

    return { descriptor: fs.openSync(filePath, EMPTY_THEN_APPEND), error: null };
  } catch (error) {
    return { descriptor: null, error: new RuntimeLogNotWrittenError(filePath, { cause: error }) };
  }
}

function spawnWritingTo({ descriptor }: OpenedLog, executablePath: string, args: readonly string[]): ChildProcess {
  const output = descriptor ?? 'ignore';

  try {
    return spawn(executablePath, args, { detached: true, stdio: ['ignore', output, output], windowsHide: true });
  } finally {
    if (descriptor !== null) {
      fs.closeSync(descriptor);
    }
  }
}

export function createNodeLlamaServerLauncher({ logFilePath }: NodeLlamaServerLauncherOptions): LlamaServerLauncher {
  return {
    launch(executablePath, args) {
      const log = openLog(logFilePath);
      const spawned = spawnWritingTo(log, executablePath, args);
      spawned.unref();

      return {
        logError: log.error,
        pid: spawned.pid ?? null,
        onError(listener) {
          spawned.on('error', listener);
        },
        onExit(listener) {
          spawned.on('exit', (code) => listener(code));
        },
        terminate() {
          spawned.kill('SIGTERM');
        },
        forceKill() {
          spawned.kill('SIGKILL');
        },
      };
    },
  };
}
