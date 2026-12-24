import { execFile } from 'node:child_process';

import { hasErrnoCode } from '../errno.js';
import { CommandNotFoundError, type CommandRunner } from './command-runner.js';

function leaveOutcomeToExitCode(): void {}

export const nodeCommandRunner: CommandRunner = (command, args, { input, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const child = execFile(command, args, { timeout: timeoutMs, windowsHide: true }, (error, stdout, stderr) => {
      if (error === null) {
        resolve({ exitCode: 0, stderr, stdout });
      } else if (typeof error.code === 'number') {
        resolve({ exitCode: error.code, stderr, stdout });
      } else if (hasErrnoCode(error, 'ENOENT')) {
        reject(new CommandNotFoundError(command));
      } else {
        reject(error);
      }
    });

    child.stdin?.on('error', leaveOutcomeToExitCode);
    child.stdin?.end(input);
  });
