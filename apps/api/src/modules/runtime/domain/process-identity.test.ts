import { describe, expect, it } from 'vitest';

import { findProcessMismatch, type ProcessIdentity } from './process-identity.js';

const START_TIME = '2026-12-25T09:00:00.000Z';
const WINDOWS_PATH = 'D:\\Нейро\\Immersion AI\\bin\\llama-server.exe';
const POSIX_PATH = '/home/user/Immersion AI/bin/llama-server';

function windowsProcess(path: string, startTime = START_TIME): ProcessIdentity {
  return { image: { kind: 'executable-path', path }, startTime };
}

function posixProcess(commandLine: string, startTime = START_TIME): ProcessIdentity {
  return { image: { commandLine, kind: 'command-line' }, startTime };
}

describe('findProcessMismatch', () => {
  it('matches the executable case-insensitively only on Windows', () => {
    const process = windowsProcess('d:\\НЕЙРО\\immersion ai\\BIN\\Llama-Server.exe');
    const linuxProcess = windowsProcess(POSIX_PATH.toUpperCase());

    expect(findProcessMismatch(process, { executablePath: WINDOWS_PATH, startTime: null }, 'win32')).toBeNull();
    expect(findProcessMismatch(linuxProcess, { executablePath: POSIX_PATH, startTime: null }, 'linux')).toBe(
      'another-executable',
    );
  });

  it('rejects the llama-server of another folder', () => {
    const process = windowsProcess('D:\\Другая копия\\bin\\llama-server.exe');

    expect(findProcessMismatch(process, { executablePath: WINDOWS_PATH, startTime: null }, 'win32')).toBe(
      'another-executable',
    );
  });

  it.each([
    ['with arguments', `${POSIX_PATH} -m /models/Квен 14B.gguf`],
    ['without arguments', POSIX_PATH],
  ])('matches a command line %s whose executable path contains spaces', (_case, commandLine) => {
    expect(
      findProcessMismatch(posixProcess(commandLine), { executablePath: POSIX_PATH, startTime: START_TIME }, 'linux'),
    ).toBeNull();
  });

  it.each([
    ['merely starts with a longer path', `${POSIX_PATH}-old -m model.gguf`],
    ['only names the executable as an argument', `/usr/bin/vim ${POSIX_PATH}`],
  ])('rejects a command line that %s', (_case, commandLine) => {
    expect(
      findProcessMismatch(posixProcess(commandLine), { executablePath: POSIX_PATH, startTime: null }, 'linux'),
    ).toBe('another-executable');
  });

  it.each([
    ['later', '2026-12-25T09:00:02.001Z'],
    ['earlier', '2026-12-25T08:59:57.999Z'],
  ])('rejects a process of the same executable that started %s than recorded', (_case, startTime) => {
    const process = windowsProcess(WINDOWS_PATH, startTime);

    expect(findProcessMismatch(process, { executablePath: WINDOWS_PATH, startTime: START_TIME }, 'win32')).toBe(
      'another-start-time',
    );
  });

  it('accepts a start time two seconds off, since ps on Linux derives it from a boot time that may shift', () => {
    const process = posixProcess(POSIX_PATH, '2026-12-25T09:00:02.000Z');

    expect(findProcessMismatch(process, { executablePath: POSIX_PATH, startTime: START_TIME }, 'linux')).toBeNull();
  });

  it('verifies a record without a start time by executable alone', () => {
    const process = windowsProcess(WINDOWS_PATH, '2020-01-01T00:00:00.000Z');

    expect(findProcessMismatch(process, { executablePath: WINDOWS_PATH, startTime: null }, 'win32')).toBeNull();
  });
});
