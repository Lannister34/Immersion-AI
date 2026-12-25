import { describe, expect, it, vi } from 'vitest';

import type { CommandResult, CommandRunner } from '../../../platform/process/command-runner.js';
import { createProcessIdentityProbe } from './process-identity-probe.js';

const PID = 900_001;

function printed(stdout: string, exitCode = 0, stderr = ''): CommandResult {
  return { exitCode, stderr, stdout };
}

function arrange(platform: NodeJS.Platform, result: CommandResult) {
  const commandRunner = vi.fn<CommandRunner>().mockResolvedValue(result);
  const { signal } = new AbortController();
  const probe = createProcessIdentityProbe({ commandRunner, platform });

  return { commandRunner, read: () => probe.read(PID, { signal }), signal };
}

describe('process identity probe on Windows', () => {
  it('sends the pid through input, never through the script', async () => {
    const { commandRunner, read, signal } = arrange('win32', printed('{"executablePath":null,"startTime":null}\r\n'));

    await read();

    const [command, args, options] = commandRunner.mock.calls[0] ?? [];
    expect(command).toBe('powershell');
    expect(args?.join(' ')).not.toContain(String(PID));
    expect(Buffer.from(options?.input ?? '', 'base64').toString('utf8')).toBe(String(PID));
    expect(options).toMatchObject({ signal, timeoutMs: 10_000 });
  });

  it('reads the executable and the start time from the last line', async () => {
    const line = JSON.stringify({
      executablePath: 'D:\\Нейро\\Immersion AI\\bin\\llama-server.exe',
      startTime: '2026-12-25T13:07:55.0879980Z',
    });

    await expect(arrange('win32', printed(`noise\r\n${line}\r\n`)).read()).resolves.toEqual({
      image: { kind: 'executable-path', path: 'D:\\Нейро\\Immersion AI\\bin\\llama-server.exe' },
      startTime: '2026-12-25T13:07:55.087Z',
    });
  });

  it.each([
    ['unknown to the system', '{"executablePath":null,"startTime":null}'],
    ['whose executable the user may not read', '{"executablePath":null,"startTime":"2026-12-25T13:07:55.0879980Z"}'],
  ])('reads a process %s as no identity', async (_case, line) => {
    await expect(arrange('win32', printed(line)).read()).resolves.toBeNull();
  });

  it.each([
    ['a non-zero exit', printed('', 1, 'Нет доступа'), 'powershell exited with code 1: Нет доступа'],
    ['empty output', printed(''), 'without printing the process'],
    ['a line of another shape', printed('{"executablePath":7}'), 'without printing the process'],
  ])('reports %s as an error, not as no identity', async (_case, result, message) => {
    await expect(arrange('win32', result).read()).rejects.toThrow(message);
  });

  it('fails when the check runs out of time', async () => {
    const timedOut = Object.assign(new Error('Command failed'), { killed: true });
    const commandRunner = vi.fn<CommandRunner>().mockRejectedValue(timedOut);
    const probe = createProcessIdentityProbe({ commandRunner, platform: 'win32' });

    await expect(probe.read(PID, { signal: new AbortController().signal })).rejects.toBe(timedOut);
  });
});

describe('process identity probe elsewhere', () => {
  it('runs ps with argv, unlimited width, UTC and the C time format', async () => {
    const { commandRunner, read, signal } = arrange('linux', printed('', 1));

    await read();

    const ps = ['ps', '-ww', '-p', String(PID), '-o', 'lstart=', '-o', 'args='];
    expect(commandRunner.mock.calls).toEqual([
      ['env', ['-u', 'LC_ALL', 'LC_TIME=C', 'TZ=UTC', ...ps], { input: '', signal, timeoutMs: 10_000 }],
    ]);
  });

  it.each([
    ['Fri Dec 25 13:07:55 2026', '2026-12-25T13:07:55.000Z'],
    ['Sat Dec  5 03:07:05 2026', '2026-12-05T03:07:05.000Z'],
  ])('reads the start time %s and the whole command line after it', async (startTime, expected) => {
    const commandLine = '/home/user/Immersion AI/bin/llama-server -m /models/Квен 14B.gguf';

    await expect(arrange('darwin', printed(`${startTime} ${commandLine}\n`)).read()).resolves.toEqual({
      image: { commandLine, kind: 'command-line' },
      startTime: expected,
    });
  });

  it('reads an unknown pid as no identity', async () => {
    await expect(arrange('linux', printed('\n', 1)).read()).resolves.toBeNull();
  });

  it.each([
    ['a ps that refused its arguments', printed('', 1, 'error: unknown option'), 'ps exited with code 1'],
    ['a missing ps', printed('', 127, 'env: ps: No such file or directory'), 'ps exited with code 127'],
    ['a line of another shape', printed('llama-server\n'), 'no start time and command line'],
  ])('reports %s as an error, not as no identity', async (_case, result, message) => {
    await expect(arrange('linux', result).read()).rejects.toThrow(message);
  });
});
