import { setTimeout as delay } from 'node:timers/promises';

import { hasErrnoCode } from '../../../platform/errno.js';
import type { CommandRunner } from '../../../platform/process/command-runner.js';
import type { OsProcessControl } from '../application/llama-server-ports.js';

const TASKKILL_TIMEOUT_MS = 10_000;
const TASKKILL_PROCESS_NOT_FOUND = 128;
const TERMINATION_CHECKS = 30;
const TERMINATION_CHECK_INTERVAL_MS = 100;

export interface NodeProcessControlDependencies {
  readonly commandRunner: CommandRunner;
  readonly platform: NodeJS.Platform;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function signalUnlessGone(pid: number, signal: 'SIGKILL' | 'SIGTERM'): void {
  try {
    process.kill(pid, signal);
  } catch (error) {
    if (!hasErrnoCode(error, 'ESRCH')) {
      throw error;
    }
  }
}

async function endWindowsProcess(pid: number, commandRunner: CommandRunner): Promise<void> {
  const { exitCode, stderr } = await commandRunner('taskkill', ['/PID', String(pid), '/F'], {
    input: '',
    signal: new AbortController().signal,
    timeoutMs: TASKKILL_TIMEOUT_MS,
  });

  if (exitCode !== 0 && exitCode !== TASKKILL_PROCESS_NOT_FOUND) {
    throw new Error(`taskkill exited with code ${exitCode}: ${stderr.trim()}`);
  }
}

async function endPosixProcess(pid: number): Promise<void> {
  signalUnlessGone(pid, 'SIGTERM');

  for (let check = 0; check < TERMINATION_CHECKS; check += 1) {
    await delay(TERMINATION_CHECK_INTERVAL_MS);

    if (!isProcessAlive(pid)) {
      return;
    }
  }

  signalUnlessGone(pid, 'SIGKILL');
}

export function createNodeProcessControl({
  commandRunner,
  platform,
}: NodeProcessControlDependencies): OsProcessControl {
  return {
    isAlive: isProcessAlive,

    async kill(pid) {
      if (!isProcessAlive(pid)) {
        return;
      }

      await (platform === 'win32' ? endWindowsProcess(pid, commandRunner) : endPosixProcess(pid));
    },
  };
}
