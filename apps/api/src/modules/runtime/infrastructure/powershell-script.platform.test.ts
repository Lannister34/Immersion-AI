import { describe, expect, it } from 'vitest';

import type { CommandResult } from '../../../platform/process/command-runner.js';
import { nodeCommandRunner } from '../../../platform/process/node-command-runner.js';
import { buildPickerInvocation } from './directory-picker-invocation.js';
import { classifyPickerOutcome } from './directory-picker-outcome.js';
import { PowerShellScript } from './powershell-script.js';

const RUN_TIMEOUT_MS = 60_000;
const HOSTILE_PATH = 'D:\\Модели‘’‚‛; Write-Output INJECTED; ’';

function runScript(script: PowerShellScript, input: string): Promise<CommandResult> {
  const { args, command, input: encodedInput } = script.invocation(input);

  return nodeCommandRunner(command, args, {
    input: encodedInput,
    signal: new AbortController().signal,
    timeoutMs: RUN_TIMEOUT_MS,
  });
}

describe.runIf(process.platform === 'win32')('PowerShellScript against Windows PowerShell', () => {
  it('gives a Cyrillic path with typographic quotes back intact, although PowerShell reads those as quotes and writes the OEM code page', async () => {
    await expect(runScript(PowerShellScript.constant`$ImmersionInput`, HOSTILE_PATH)).resolves.toEqual({
      exitCode: 0,
      stderr: '',
      stdout: `${HOSTILE_PATH}\r\n`,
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

  it.each([
    ['OK', { kind: 'picked', path: HOSTILE_PATH }],
    ['Cancel', { kind: 'cancelled' }],
  ])('ends the directory picker with one result line the API reads back intact, for the dialog answer %s', async (answer, outcome) => {
    const resultLine = buildPickerInvocation('win32', '').args.at(-1)?.trimEnd().split('\n').at(-1);
    const answeredDialog = PowerShellScript.constant`$dialog = $ImmersionInput | ConvertFrom-Json
$result = $dialog.answer
& ([ScriptBlock]::Create($dialog.resultLine))`;
    const result = await runScript(answeredDialog, JSON.stringify({ answer, resultLine, SelectedPath: HOSTILE_PATH }));

    expect(result.stdout.match(/\n/gu)).toHaveLength(1);
    expect(classifyPickerOutcome('powershell', result)).toEqual(outcome);
  });
});
