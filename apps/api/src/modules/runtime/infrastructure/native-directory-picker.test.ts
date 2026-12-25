import { describe, expect, it, vi } from 'vitest';

import {
  CommandNotFoundError,
  type CommandResult,
  type CommandRunner,
} from '../../../platform/process/command-runner.js';
import { PathPickerUnsupportedError } from '../application/runtime-errors.js';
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
  it.each<[NodeJS.Platform, string]>([
    ['win32', 'D:\\Модели’\r\n'],
    ['darwin', '/Users/me/Модели’/\n'],
    ['linux', '/home/me/Модели’\n'],
  ])('returns the directory the %s dialog printed', async (platform, stdout) => {
    const { picker } = pickerAnswering(platform, { stdout });

    await expect(picker.pick('', CONNECTED)).resolves.toBe(stdout.trim());
  });

  it('hands the Windows dialog its initial path through stdin, never the command line', async () => {
    const { commandRunner, picker } = pickerAnswering('win32', { stdout: 'D:\\models\r\n' });

    await picker.pick(HOSTILE_PATH, CONNECTED);

    const [command, args, options] = commandRunner.mock.calls[0] ?? [];

    expect(command).toBe('powershell');
    expect(args?.join('\n')).not.toContain('INJECTED');
    expect(Buffer.from(options?.input ?? '', 'base64').toString('utf8')).toBe(HOSTILE_PATH);
  });

  it('reads empty output as a cancel on Windows, where the script prints nothing for a closed dialog', async () => {
    await expect(pickerAnswering('win32', { stdout: '\r\n' }).picker.pick('', CONNECTED)).resolves.toBeNull();
  });

  it('reports a failed PowerShell script on Windows with its message instead of treating it as a cancel', async () => {
    const { picker } = pickerAnswering('win32', { exitCode: 1, stderr: 'Add-Type : отказано в доступе' });

    await expect(picker.pick('', CONNECTED)).rejects.toThrow('exited with code 1: Add-Type : отказано в доступе');
  });

  it('reads a user cancel on macOS as a cancel and any other AppleScript error as a failure', async () => {
    const canceled = pickerAnswering('darwin', { exitCode: 1, stderr: 'execution error: User canceled. (-128)' });
    const failed = pickerAnswering('darwin', { exitCode: 1, stderr: 'execution error: Can’t make file. (-1700)' });

    await expect(canceled.picker.pick('', CONNECTED)).resolves.toBeNull();
    await expect(failed.picker.pick('', CONNECTED)).rejects.toThrow('exited with code 1');
  });

  it('reads the zenity cancel button as a cancel', async () => {
    await expect(pickerAnswering('linux', { exitCode: 1 }).picker.pick('', CONNECTED)).resolves.toBeNull();
  });

  it.each([
    'Gtk-WARNING **: cannot open display: :0',
    'Gtk-WARNING **: 12:00:00: Failed to open display',
  ])('reports the picker as unsupported when zenity cannot open a display: %s', async (stderr) => {
    const { picker } = pickerAnswering('linux', { exitCode: 1, stderr });

    await expect(picker.pick('', CONNECTED)).rejects.toBeInstanceOf(PathPickerUnsupportedError);
  });

  it('reports a dialog tool that exited with another code instead of treating it as a cancel', async () => {
    await expect(pickerAnswering('linux', { exitCode: 255 }).picker.pick('', CONNECTED)).rejects.toThrow(
      'exited with code 255',
    );
  });

  it('reports a dialog killed by the timeout instead of treating it as a cancel', async () => {
    const killed = Object.assign(new Error('Command failed: zenity'), { killed: true });

    await expect(pickerFailing('linux', killed).pick('', CONNECTED)).rejects.toBe(killed);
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

  it('reports a dialog tool that exited without printing a path on Linux instead of treating it as a cancel', async () => {
    await expect(pickerAnswering('linux', {}).picker.pick('', CONNECTED)).rejects.toThrow('without printing a path');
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
