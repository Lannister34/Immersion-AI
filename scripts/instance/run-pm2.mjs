import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const PROCESS_LIST_TIMEOUT_MS = 60_000;

export class Pm2NotInstalledError extends Error {
  constructor(root) {
    super(`pm2 is not installed in ${root}; run corepack pnpm install there first`);
    this.name = 'Pm2NotInstalledError';
  }
}

function pm2Command(root, args) {
  const pm2Bin = path.join(root, 'node_modules', 'pm2', 'bin', 'pm2');

  if (!existsSync(pm2Bin)) {
    throw new Pm2NotInstalledError(root);
  }

  return [pm2Bin, ...args];
}

export function capturePm2(root, args) {
  const result = spawnSync(process.execPath, pm2Command(root, args), {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: PROCESS_LIST_TIMEOUT_MS,
    windowsHide: true,
  });

  if (result.error) {
    throw new Error(`Cannot run pm2 ${args[0]}: ${result.error.message}`);
  }

  return { status: result.status ?? 1, stdout: result.stdout };
}

export function runPm2Together(root, commands) {
  const runs = commands.map(
    (args) =>
      new Promise((resolve, reject) => {
        const child = spawn(process.execPath, pm2Command(root, args), {
          cwd: root,
          stdio: 'inherit',
          windowsHide: true,
        });
        child.once('error', (error) => reject(new Error(`Cannot run pm2 ${args[0]}: ${error.message}`)));
        child.once('exit', (code) => resolve(code ?? 1));
      }),
  );
  return Promise.all(runs).then((codes) => Math.max(0, ...codes));
}
