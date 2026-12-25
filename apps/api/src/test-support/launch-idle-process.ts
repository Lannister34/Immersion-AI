import { onTestFinished } from 'vitest';

import type { LlamaServerHost } from '../modules/runtime/index.js';

export interface IdleProcessOptions {
  readonly extraArgs?: readonly string[];
}

export interface IdleProcess {
  readonly exited: Promise<void>;
  readonly pid: number;
}

export function launchIdleProcess(
  launcher: LlamaServerHost['launcher'],
  { extraArgs = [] }: IdleProcessOptions = {},
): IdleProcess {
  const launched = launcher.launch(process.execPath, ['-e', 'setTimeout(() => {}, 60_000);', '--', ...extraArgs]);
  const exited = new Promise<void>((resolve) => launched.onExit(() => resolve()));

  if (launched.pid === null) {
    throw new Error('The test process did not start.');
  }

  onTestFinished(async () => {
    launched.forceKill();
    await exited;
  });

  return { exited, pid: launched.pid };
}
