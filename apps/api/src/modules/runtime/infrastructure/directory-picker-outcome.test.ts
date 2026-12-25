import { describe, expect, it } from 'vitest';

import type { CommandResult } from '../../../platform/process/command-runner.js';
import { classifyPickerOutcome, type PickerTool } from './directory-picker-outcome.js';

function outcomeOf(tool: PickerTool, result: Partial<CommandResult>) {
  return classifyPickerOutcome(tool, { exitCode: 0, stderr: '', stdout: '', ...result });
}

describe('classifyPickerOutcome for the Windows script', () => {
  it('reads the path of the result line as the pick, exactly as the script printed it', () => {
    expect(outcomeOf('powershell', { stdout: '{"path":"D:\\\\Модели\\u0027 ’ {1}"}\r\n' })).toEqual({
      kind: 'picked',
      path: "D:\\Модели' ’ {1}",
    });
  });

  it('reads the last line as the result, whatever the script printed before it', () => {
    expect(outcomeOf('powershell', { stdout: 'True\r\n{"path":"D:\\\\models"}\r\n' })).toEqual({
      kind: 'picked',
      path: 'D:\\models',
    });
  });

  it('reads a null path as a cancel', () => {
    expect(outcomeOf('powershell', { stdout: '{"path":null}\r\n' })).toEqual({ kind: 'cancelled' });
  });

  it.each([
    ['nothing', ''],
    ['a blank line', '\r\n'],
    ['a bare path', 'D:\\Модели\r\n'],
    ['a line cut short', '{"path":"D:'],
    ['another object', '{"directory":"D:"}\r\n'],
    ['an empty path', '{"path":""}\r\n'],
  ])('reads a run that printed %s as a failure, never as a cancel, and leaves the output out of its detail', (_printed, stdout) => {
    expect(outcomeOf('powershell', { stdout })).toEqual({
      detail: 'exited without printing its result line',
      kind: 'failed',
    });
  });

  it('reads a non-zero exit as a failure, even after a result line', () => {
    expect(
      outcomeOf('powershell', {
        exitCode: 1,
        stderr: 'Add-Type : Отказано в доступе\r\n',
        stdout: '{"path":null}\r\n',
      }),
    ).toEqual({ detail: 'exited with code 1: Add-Type : Отказано в доступе', kind: 'failed' });
  });
});

describe('classifyPickerOutcome for osascript', () => {
  it('reads an exit 1 as a cancel only when AppleScript ends with error -128, the user-canceled code', () => {
    expect(outcomeOf('osascript', { exitCode: 1, stderr: 'execution error: User canceled. (-128)\n' })).toEqual({
      kind: 'cancelled',
    });
    expect(outcomeOf('osascript', { exitCode: 1, stderr: 'execution error: Can’t make file. (-1700)' })).toMatchObject({
      kind: 'failed',
    });
    expect(
      outcomeOf('osascript', { exitCode: 1, stderr: 'execution error: No folder "a (-128) b". (-43)' }),
    ).toMatchObject({ kind: 'failed' });
    expect(outcomeOf('osascript', { exitCode: 1 })).toMatchObject({ kind: 'failed' });
  });
});

describe('classifyPickerOutcome for zenity', () => {
  it('reads an exit 1 as a cancel, even when GTK prints a harmless message on the way out', () => {
    expect(outcomeOf('zenity', { exitCode: 1 })).toEqual({ kind: 'cancelled' });
    expect(
      outcomeOf('zenity', { exitCode: 1, stderr: 'Gtk-Message: GtkDialog mapped without a transient parent' }),
    ).toEqual({ kind: 'cancelled' });
  });

  it.each([
    'Gtk-WARNING **: cannot open display: :0',
    'Gtk-WARNING **: 12:00:00: Failed to open display',
  ])('reads a missing display as unsupported in the wording of GTK 3 and of GTK 4: %s', (stderr) => {
    expect(outcomeOf('zenity', { exitCode: 1, stderr })).toEqual({ kind: 'unsupported' });
  });

  it('reads any other exit code as a failure', () => {
    expect(outcomeOf('zenity', { exitCode: 5 })).toMatchObject({ kind: 'failed' });
    expect(outcomeOf('zenity', { exitCode: 255 })).toMatchObject({ kind: 'failed' });
  });
});

describe('classifyPickerOutcome for the tools that print a bare path', () => {
  it.each<PickerTool>(['osascript', 'zenity'])('reads a %s run that printed no path as a failure', (tool) => {
    expect(outcomeOf(tool, { stdout: '\n' })).toEqual({ detail: 'exited without printing a path', kind: 'failed' });
  });
});
