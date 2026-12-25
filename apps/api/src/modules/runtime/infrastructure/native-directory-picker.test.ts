import { describe, expect, it, vi } from 'vitest';

import {
  CommandNotFoundError,
  type CommandResult,
  type CommandRunner,
} from '../../../platform/process/command-runner.js';
import { DirectoryPickerFailedError, PathPickerUnsupportedError } from '../application/runtime-errors.js';
import { createNativeDirectoryPicker } from './native-directory-picker.js';

const HOSTILE_PATH = `D:/Модели’; Write-Output "INJECTED"; # it's $env:HOME;`;

const CONNECTED = { signal: new AbortController().signal };

function pickerAnswering(platform: NodeJS.Platform, result: Partial<CommandResult>) {
  const commandRunner = vi.fn<CommandRunner>().mockResolvedValue({ exitCode: 0, stderr: '', stdout: '', ...result });

  return { commandRunner, picker: createNativeDirectoryPicker({ commandRunner, platform }) };
}

function pickerFailing(platform: NodeJS.Platform, error: Error) {
  return createNativeDirectoryPicker({ commandRunner: vi.fn<CommandRunner>().mockRejectedValue(error), platform });
}

describe('createNativeDirectoryPicker', () => {
  it.each<[NodeJS.Platform, string, string]>([
    ['win32', '{"path":"D:\\\\Модели’"}\r\n', 'D:\\Модели’'],
    ['darwin', '/Users/me/Модели’/\n', '/Users/me/Модели’/'],
    ['linux', '/home/me/Модели’\n', '/home/me/Модели’'],
  ])('returns the directory the %s dialog printed', async (platform, stdout, picked) => {
    const { picker } = pickerAnswering(platform, { stdout });

    await expect(picker.pick('', CONNECTED)).resolves.toBe(picked);
  });

  it('hands the Windows dialog its initial path through stdin, never the command line', async () => {
    const { commandRunner, picker } = pickerAnswering('win32', { stdout: '{"path":null}\r\n' });

    await picker.pick(HOSTILE_PATH, CONNECTED);

    const [command, args, options] = commandRunner.mock.calls[0] ?? [];

    expect(command).toBe('powershell');
    expect(args?.join('\n')).not.toContain('INJECTED');
    expect(Buffer.from(options?.input ?? '', 'base64').toString('utf8')).toBe(HOSTILE_PATH);
  });

  it.each<[NodeJS.Platform, Partial<CommandResult>]>([
    ['win32', { stdout: '{"path":null}\r\n' }],
    ['darwin', { exitCode: 1, stderr: 'execution error: User canceled. (-128)' }],
    ['linux', { exitCode: 1 }],
  ])('answers a dialog the user closed on %s with no path', async (platform, result) => {
    await expect(pickerAnswering(platform, result).picker.pick('', CONNECTED)).resolves.toBeNull();
  });

  it.each<[NodeJS.Platform, string, Partial<CommandResult>]>([
    [
      'win32',
      'powershell exited with code 1: Add-Type : отказано в доступе',
      { exitCode: 1, stderr: 'Add-Type : отказано в доступе' },
    ],
    ['win32', 'powershell exited without printing its result line', {}],
    ['darwin', 'osascript exited with code 1', { exitCode: 1, stderr: 'execution error: Can’t make file. (-1700)' }],
    ['linux', 'zenity exited with code 255', { exitCode: 255 }],
    ['linux', 'zenity exited without printing a path', {}],
  ])('reports a dialog tool that failed on %s as a failure, not a cancel: %s', async (platform, detail, result) => {
    const pick = pickerAnswering(platform, result).picker.pick('', CONNECTED);

    await expect(pick).rejects.toBeInstanceOf(DirectoryPickerFailedError);
    await expect(pick).rejects.toThrow(detail);
  });

  it('reports the picker as unsupported when zenity cannot open a display', async () => {
    const { picker } = pickerAnswering('linux', { exitCode: 1, stderr: 'Gtk-WARNING **: cannot open display: :0' });

    await expect(picker.pick('', CONNECTED)).rejects.toBeInstanceOf(PathPickerUnsupportedError);
  });

  it('reports a dialog killed by the timeout as a failure that keeps its cause, not as a cancel', async () => {
    const killed = Object.assign(new Error('Command failed: zenity'), { killed: true });
    const pick = pickerFailing('linux', killed).pick('', CONNECTED);

    await expect(pick).rejects.toBeInstanceOf(DirectoryPickerFailedError);
    await expect(pick).rejects.toThrow('zenity was closed after 300 s without an answer');
    await expect(pick).rejects.toMatchObject({ cause: killed });
  });

  it('does not blame the timeout for a dialog tool that could not be run', async () => {
    const denied = Object.assign(new Error('spawn zenity EACCES'), { code: 'EACCES' });
    const pick = pickerFailing('linux', denied).pick('', CONNECTED);

    await expect(pick).rejects.toThrow('zenity did not run to completion');
    await expect(pick).rejects.toMatchObject({ cause: denied });
  });

  it('closes the dialog when its caller goes away, and fails with the reason the caller left', async () => {
    const caller = new AbortController();
    const reason = new Error('Вкладка закрыта');
    const commandRunner = vi.fn<CommandRunner>(
      (_command, _args, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    const pick = createNativeDirectoryPicker({ commandRunner, platform: 'win32' }).pick('', { signal: caller.signal });

    caller.abort(reason);

    await expect(pick).rejects.toBe(reason);
  });

  it('reports the picker as unsupported when the dialog tool is not installed', async () => {
    const picker = pickerFailing('linux', new CommandNotFoundError('zenity'));

    await expect(picker.pick('', CONNECTED)).rejects.toBeInstanceOf(PathPickerUnsupportedError);
  });

  it('reports the picker as unsupported on a platform without a dialog tool, before running anything', async () => {
    const { commandRunner, picker } = pickerAnswering('freebsd', {});

    await expect(picker.pick('', CONNECTED)).rejects.toBeInstanceOf(PathPickerUnsupportedError);
    expect(commandRunner).not.toHaveBeenCalled();
  });
});
