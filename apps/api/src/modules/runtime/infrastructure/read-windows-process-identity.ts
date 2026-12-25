import type { CommandResult } from '../../../platform/process/command-runner.js';
import type { ProcessIdentity } from '../domain/process-identity.js';
import { parseLastJsonLine } from './parse-last-json-line.js';
import { WindowsProcessSchema } from './windows-process-schema.js';

export function readWindowsProcessIdentity({ exitCode, stderr, stdout }: CommandResult): ProcessIdentity | null {
  if (exitCode !== 0) {
    throw new Error(`powershell exited with code ${exitCode}: ${stderr.trim()}`);
  }

  const result = WindowsProcessSchema.safeParse(parseLastJsonLine(stdout));

  if (!result.success) {
    throw new Error('powershell exited without printing the process it was asked about');
  }

  const { executablePath, startTime } = result.data;

  return executablePath === null || startTime === null
    ? null
    : { image: { kind: 'executable-path', path: executablePath }, startTime: new Date(startTime).toISOString() };
}
