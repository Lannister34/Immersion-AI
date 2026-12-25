import { execSync } from 'node:child_process';

import type { LogPort } from '../../../platform/logging/log-port.js';
import type { OsProcessControl } from '../application/llama-server-ports.js';

export interface NodeProcessControlOptions {
  readonly logger: LogPort;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function createNodeProcessControl({ logger }: NodeProcessControlOptions): OsProcessControl {
  return {
    isAlive: isProcessAlive,
    async kill(pid) {
      if (!isProcessAlive(pid)) {
        return;
      }

      try {
        if (process.platform === 'win32') {
          execSync(`taskkill /PID ${pid} /F /T`, {
            stdio: 'ignore',
            windowsHide: true,
          });
          return;
        }

        process.kill(pid, 'SIGTERM');
        await new Promise((resolve) => setTimeout(resolve, 3000));

        if (isProcessAlive(pid)) {
          process.kill(pid, 'SIGKILL');
        }
      } catch (error) {
        logger.error({ err: error, pid }, 'llm-process: failed to kill process');
      }
    },
  };
}
