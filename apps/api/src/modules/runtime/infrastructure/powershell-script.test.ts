import { describe, expect, it } from 'vitest';

import { PowerShellScript } from './powershell-script.js';

const HOSTILE_INPUT = `D:\\Модели’; Write-Output "INJECTED"; ‘‚‛ # it's $env:HOME;`;

function scriptText(script: PowerShellScript, input = ''): string {
  return script.invocation(input).args.at(-1) ?? '';
}

describe('PowerShellScript', () => {
  it('sends the input only through stdin, so the command line is the same for every input', () => {
    const script = PowerShellScript.constant`$ImmersionInput`;
    const hostile = script.invocation(HOSTILE_INPUT);

    expect(hostile.args).toEqual(script.invocation('').args);
    expect(Buffer.from(hostile.input, 'base64').toString('utf8')).toBe(HOSTILE_INPUT);
  });

  it('keeps the input on one line of ASCII, which every console code page reads the same', () => {
    const { input } = PowerShellScript.constant`$ImmersionInput`.invocation(`${HOSTILE_INPUT}\r\nвторая строка`);

    expect(input).toMatch(/^[A-Za-z0-9+/=]+\n$/u);
  });

  it('does not compile a value interpolated into a script', () => {
    const callerPath = 'D:\\Модели';
    // @ts-expect-error interpolating a value into a script must not compile
    const script = PowerShellScript.constant`Get-ChildItem '${callerPath}'`;

    expect(scriptText(script)).not.toContain(callerPath);
  });

  it('forces UTF-8 output first, because Windows PowerShell writes the console code page to a pipe', () => {
    const [firstLine] = scriptText(PowerShellScript.constant`$ImmersionInput`).split('\n');

    expect(firstLine).toBe('[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)');
  });

  it('stops the script at its first error, so a failed script exits non-zero instead of printing nothing', () => {
    const [, secondLine] = scriptText(PowerShellScript.constant`$ImmersionInput`).split('\n');

    expect(secondLine).toBe("$ErrorActionPreference = 'Stop'");
  });
});
