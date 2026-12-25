import { spawn } from 'node:child_process';

import type { LlamaServerLauncher } from '../application/llama-server-ports.js';

function splitChunkIntoLines(data: Buffer): string[] {
  return data.toString().split('\n').filter(Boolean);
}

export function createNodeLlamaServerLauncher(): LlamaServerLauncher {
  return {
    launch(executablePath, args, onOutputLine) {
      const spawned = spawn(executablePath, args, {
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      spawned.stdout?.on('data', (data: Buffer) => {
        for (const line of splitChunkIntoLines(data)) {
          onOutputLine('stdout', line);
        }
      });

      spawned.stderr?.on('data', (data: Buffer) => {
        for (const line of splitChunkIntoLines(data)) {
          onOutputLine('stderr', line);
        }
      });

      spawned.unref();

      return {
        pid: spawned.pid ?? null,
        hasExited: () => spawned.exitCode !== null || spawned.signalCode !== null,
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
