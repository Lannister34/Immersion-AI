import type { CommandResult } from '../../../platform/process/command-runner.js';
import type { ProcessIdentity } from '../domain/process-identity.js';

const START_TIME_AND_COMMAND_LINE = /^\s*(\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4}) (.+)$/su;

export function readPosixProcessIdentity({ exitCode, stderr, stdout }: CommandResult): ProcessIdentity | null {
  if (exitCode === 1 && stdout.trim() === '' && stderr.trim() === '') {
    return null;
  }

  if (exitCode !== 0) {
    throw new Error(`ps exited with code ${exitCode}: ${stderr.trim()}`);
  }

  const [, startTime, commandLine] = START_TIME_AND_COMMAND_LINE.exec(stdout.trimEnd()) ?? [];

  if (startTime === undefined || commandLine === undefined) {
    throw new Error('ps printed no start time and command line');
  }

  return {
    image: { commandLine: commandLine.trimStart(), kind: 'command-line' },
    startTime: new Date(`${startTime} UTC`).toISOString(),
  };
}
