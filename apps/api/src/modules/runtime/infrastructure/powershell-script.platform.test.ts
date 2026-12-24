import { describe, expect, it } from 'vitest';

import type { CommandResult } from '../../../platform/process/command-runner.js';
import { nodeCommandRunner } from '../../../platform/process/node-command-runner.js';
import { buildPickerInvocation } from './directory-picker-invocation.js';
import { PowerShellScript } from './powershell-script.js';

const RUN_TIMEOUT_MS = 60_000;

function runScript(script: PowerShellScript, input: string): Promise<CommandResult> {
  const { args, command, input: encodedInput } = script.invocation(input);

  return nodeCommandRunner(command, args, { input: encodedInput, timeoutMs: RUN_TIMEOUT_MS });
}

describe.runIf(process.platform === 'win32')(
  'PowerShellScript against Windows PowerShell',
  { timeout: RUN_TIMEOUT_MS },
  () => {
    it('gives a Cyrillic path with typographic quotes back intact, although PowerShell reads those as quotes and writes the OEM code page', async () => {
      const path = 'D:\\Модели‘’‚‛; Write-Output INJECTED; ’';

      await expect(runScript(PowerShellScript.constant`$ImmersionInput`, path)).resolves.toEqual({
        exitCode: 0,
        stderr: '',
        stdout: `${path}\r\n`,
      });
    });

    it('reads an empty input as an empty value', async () => {
      const script = PowerShellScript.constant`if ($ImmersionInput) { 'full' } else { 'empty' }`;

      await expect(runScript(script, '')).resolves.toMatchObject({ exitCode: 0, stdout: 'empty\r\n' });
    });

    it('exits non-zero at the first error, even one PowerShell would carry on after, and names it readably', async () => {
      const script = PowerShellScript.constant`Write-Error 'Нет доступа'; 'carried on'`;
      const result = await runScript(script, '');

      expect(result).toMatchObject({ exitCode: 1, stdout: '' });
      expect(result.stderr).toContain('Нет доступа');
    });

    it('parses the directory picker script, checked without running it, so no dialog opens', async () => {
      const pickerScript = buildPickerInvocation('win32', '').args.at(-1) ?? '';
      const parseOnly = PowerShellScript.constant`[void][ScriptBlock]::Create($ImmersionInput); 'parsed'`;

      expect(pickerScript).toContain('ShowDialog');
      await expect(runScript(parseOnly, pickerScript)).resolves.toMatchObject({ exitCode: 0, stdout: 'parsed\r\n' });
    });
  },
);
