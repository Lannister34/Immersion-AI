import type { CommandResult } from '../../../platform/process/command-runner.js';
import type { ProcessIdentity } from '../domain/process-identity.js';
import { PowerShellScript } from './powershell-script.js';
import { readPosixProcessIdentity } from './read-posix-process-identity.js';
import { readWindowsProcessIdentity } from './read-windows-process-identity.js';

const WINDOWS_PROCESS_SCRIPT = PowerShellScript.constant`$filter = "ProcessId = $([int]$ImmersionInput)"
$process = Get-CimInstance -ClassName Win32_Process -Filter $filter -Property ExecutablePath, CreationDate
$startTime = if ($process.CreationDate) { $process.CreationDate.ToUniversalTime().ToString('o') } else { $null }
@{ executablePath = $process.ExecutablePath; startTime = $startTime } | ConvertTo-Json -Compress
`;

export interface ProcessIdentityQuery {
  readonly args: readonly string[];
  readonly command: string;
  readonly input: string;
  readonly readIdentity: (result: CommandResult) => ProcessIdentity | null;
}

export function buildProcessIdentityQuery(pid: number, platform: NodeJS.Platform): ProcessIdentityQuery {
  if (platform === 'win32') {
    return { ...WINDOWS_PROCESS_SCRIPT.invocation(String(pid)), readIdentity: readWindowsProcessIdentity };
  }

  const ps = ['ps', '-ww', '-p', String(pid), '-o', 'lstart=', '-o', 'args='];

  return {
    args: ['-u', 'LC_ALL', 'LC_TIME=C', 'TZ=UTC', ...ps],
    command: 'env',
    input: '',
    readIdentity: readPosixProcessIdentity,
  };
}
