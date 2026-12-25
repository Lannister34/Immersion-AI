import { execFile } from 'node:child_process';

import { hasErrnoCode } from '../errno.js';
import { CommandNotFoundError, type CommandRunner } from './command-runner.js';
import { decodeDiagnosticOutput } from './decode-diagnostic-output.js';

function leaveOutcomeToExitCode(): void {}

export const nodeCommandRunner: CommandRunner = (command, args, { input, signal, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      command,
      args,
      { encoding: 'buffer', signal, timeout: timeoutMs, windowsHide: true },
      (error, stdoutBytes, stderrBytes) => {
        const stdout = stdoutBytes.toString('utf8');
        const stderr = decodeDiagnosticOutput(stderrBytes);

        if (error === null) {
          resolve({ exitCode: 0, stderr, stdout });
        } else if (signal.aborted) {
          reject(signal.reason);
        } else if (typeof error.code === 'number') {
          resolve({ exitCode: error.code, stderr, stdout });
        } else if (hasErrnoCode(error, 'ENOENT')) {
          reject(new CommandNotFoundError(command));
        } else {
          reject(error);
        }
      },
    );

    child.stdin?.on('error', leaveOutcomeToExitCode);
    child.stdin?.end(input);
  });
