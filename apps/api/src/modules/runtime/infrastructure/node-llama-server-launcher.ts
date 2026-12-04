import { type ChildProcess, spawn } from 'node:child_process';

export type LlamaServerOutputStream = 'stderr' | 'stdout';

export type LlamaServerOutputListener = (stream: LlamaServerOutputStream, line: string) => void;

export interface LlamaServerLauncher {
  launch(executablePath: string, args: readonly string[], onOutputLine: LlamaServerOutputListener): ChildProcess;
}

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

      return spawned;
    },
  };
}
