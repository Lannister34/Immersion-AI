import { describe, expect, it } from 'vitest';

import { PathPickerUnsupportedError } from '../application/runtime-errors.js';
import { buildPickerInvocation } from './directory-picker-invocation.js';

const POWERSHELL_QUOTES = ["'", '"', '\u2018', '\u2019', '\u201a', '\u201b', '\u201c', '\u201d', '\u201e'];

describe('buildPickerInvocation on Windows', () => {
  it.each(POWERSHELL_QUOTES)('keeps a Cyrillic path with the quote %s out of the command line', (quote) => {
    const hostilePath = `D:\\Модели${quote}; Write-Output INJECTED; ${quote}`;
    const { args, command, input } = buildPickerInvocation('win32', hostilePath);

    expect(command).toBe('powershell');
    expect(args).toEqual(buildPickerInvocation('win32', '').args);
    expect(Buffer.from(input, 'base64').toString('utf8')).toBe(hostilePath);
  });
});

describe('buildPickerInvocation on macOS', () => {
  function scriptOf(args: readonly string[]): readonly string[] {
    return args.slice(0, args.indexOf('--'));
  }

  it('hands osascript the initial path as the argument of a constant script, not as script text', () => {
    const hostilePath = '/Users/me/Модели”; do shell script "touch /tmp/pwned"';
    const { args, command } = buildPickerInvocation('darwin', hostilePath);

    expect(command).toBe('osascript');
    expect(args.slice(-2)).toEqual(['--', hostilePath]);
    expect(scriptOf(args)).toEqual(scriptOf(buildPickerInvocation('darwin', '/Users/me').args));
    expect(scriptOf(args).join('\n')).toContain('default location POSIX file (last item of argv)');
  });

  it('ends the osascript options before a path that looks like one, since -e adds a line of script', () => {
    const { args } = buildPickerInvocation('darwin', '-eproperty pwned : do shell script "id"');

    expect(args.indexOf('--')).toBe(args.length - 2);
  });

  it('opens at the default location when no initial path is given', () => {
    expect(buildPickerInvocation('darwin', '').args).toEqual(['-e', 'POSIX path of (choose folder)']);
  });
});

describe('buildPickerInvocation on Linux', () => {
  it('hands zenity the initial path inside its own argument', () => {
    const { args, command } = buildPickerInvocation('linux', '/home/me/Модели ’; $(id)');

    expect(command).toBe('zenity');
    expect(args).toEqual(['--file-selection', '--directory', '--filename=/home/me/Модели ’; $(id)/']);
  });
});

describe('buildPickerInvocation elsewhere', () => {
  it('reports the picker as unsupported on a platform without a dialog tool', () => {
    expect(() => buildPickerInvocation('freebsd', '')).toThrow(PathPickerUnsupportedError);
  });
});
