import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LaunchedLlamaServer } from '../modules/runtime/index.js';
import { FAKE_PROCESS_START_TIME, FakeLlamaServerHost } from './fake-llama-server-host.js';

const EXECUTABLE = 'D:/Проект/bin/llama-server';
const PORT = 59_999;

describe('FakeLlamaServerHost', () => {
  let host: FakeLlamaServerHost;
  const onOutput = vi.fn<(stream: string, line: string) => void>();
  const onExit = vi.fn<(code: number | null) => void>();
  const onError = vi.fn<(error: Error) => void>();

  function launch(): LaunchedLlamaServer {
    const server = host.launcher.launch(EXECUTABLE, ['--port', String(PORT)], onOutput);
    server.onExit(onExit);
    server.onError(onError);

    return server;
  }

  beforeEach(() => {
    host = new FakeLlamaServerHost();
    onOutput.mockReset();
    onExit.mockReset();
    onError.mockReset();
  });

  it('records a launch and gives each server a synthetic PID that is alive', () => {
    const first = launch();
    const second = launch();

    expect([first.pid, second.pid]).toEqual([900_001, 900_002]);
    expect(host.launches[0]).toEqual({ args: ['--port', String(PORT)], executablePath: EXECUTABLE, pid: 900_001 });
    expect(host.processControl.isAlive(900_001)).toBe(true);
    expect([host.launchedPid(), host.launchedPid(1)]).toEqual([900_001, 900_002]);
    expect(() => host.launchedPid(2)).toThrow('No launch number 2 of this fake host has a PID.');
  });

  it('hands output to the launch it belongs to', () => {
    launch();

    host.emitOutput(900_001, 'loading model');
    host.emitOutput(900_001, 'не хватает памяти', 'stderr');

    expect(onOutput.mock.calls).toEqual([
      ['stdout', 'loading model'],
      ['stderr', 'не хватает памяти'],
    ]);
  });

  it('reports an exit once, with the PID already gone', () => {
    launch();
    onExit.mockImplementation(() => expect(host.processControl.isAlive(900_001)).toBe(false));

    host.exit(900_001, 1);

    expect(onExit.mock.calls).toEqual([[1]]);
    expect(host.processControl.isAlive(900_001)).toBe(false);
    expect(() => host.exit(900_001, 1)).toThrow('No fake llama-server runs as process 900001.');
  });

  it('exits a server asked to terminate, later than the call, as an operating system does', async () => {
    launch().terminate();

    expect(host.terminations).toEqual([900_001]);
    expect(onExit).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(onExit.mock.calls).toEqual([[0]]);
  });

  it('keeps a server that ignores termination running until it is force-killed', async () => {
    const server = launch();
    host.ignoreTermination(900_001);

    server.terminate();
    await Promise.resolve();
    expect(host.processControl.isAlive(900_001)).toBe(true);

    server.forceKill();
    await Promise.resolve();
    expect(host.forcedKills).toEqual([900_001]);
    expect(onExit.mock.calls).toEqual([[null]]);
  });

  it('keeps a server that survives kills running through every signal until kills are allowed again', async () => {
    const server = launch();
    host.surviveKills(900_001);

    server.terminate();
    server.forceKill();
    await host.processControl.kill(900_001);
    await Promise.resolve();

    expect([host.terminations, host.forcedKills, host.kills]).toEqual([[900_001], [900_001], [900_001]]);
    expect(host.processControl.isAlive(900_001)).toBe(true);

    host.allowKills(900_001);
    server.terminate();
    await Promise.resolve();

    expect(onExit.mock.calls).toEqual([[0]]);
  });

  it('reports a signal that did not reach the server as an error, with the server still running', () => {
    launch();

    host.reportSignalError(900_001, 'kill EPERM');

    expect(onError.mock.calls).toEqual([[expect.objectContaining({ message: 'kill EPERM' })]]);
    expect(host.processControl.isAlive(900_001)).toBe(true);
  });

  it('fails only the next launch, with an error after the call and no PID', async () => {
    host.failNextLaunch('spawn ENOENT');

    const failed = launch();
    expect(failed.pid).toBeNull();
    expect(onError).not.toHaveBeenCalled();
    await Promise.resolve();

    expect(onError.mock.calls).toEqual([[expect.objectContaining({ message: 'spawn ENOENT' })]]);
    expect(launch().pid).toBe(900_001);
  });

  it('kills a server no launch of this host started, and one it did start', async () => {
    host.alive.add(42);
    launch();

    await host.processControl.kill(42);
    await host.processControl.kill(900_001);

    expect(host.kills).toEqual([42, 900_001]);
    expect([...host.alive]).toEqual([]);
    expect(onExit.mock.calls).toEqual([[null]]);
  });

  it('identifies a running server by its executable and start time, and no process that is gone or unknown', async () => {
    const { signal } = new AbortController();
    const read = (pid: number) => host.identityProbe.read(pid, { signal });
    launch();
    host.leaveRunning(42, 'C:/Windows/explorer.exe', '2026-12-25T10:30:00.000Z');
    host.alive.add(43);

    await expect(read(900_001)).resolves.toEqual({
      image: { kind: 'executable-path', path: EXECUTABLE },
      startTime: FAKE_PROCESS_START_TIME,
    });
    await expect(read(42)).resolves.toEqual({
      image: { kind: 'executable-path', path: 'C:/Windows/explorer.exe' },
      startTime: '2026-12-25T10:30:00.000Z',
    });
    await expect(read(43)).resolves.toBeNull();
    host.exit(900_001, 0);
    await expect(read(900_001)).resolves.toBeNull();
    expect(host.identityChecks).toEqual([900_001, 42, 43, 900_001]);
  });

  it('answers a health check only as arranged for its port, and records it', async () => {
    await expect(host.healthProbe.isHealthy(PORT, 2000)).resolves.toBe(false);
    host.setHealthy(PORT, true);
    await expect(host.healthProbe.isHealthy(PORT, 3000)).resolves.toBe(true);
    await expect(host.healthProbe.isHealthy(PORT + 1, 3000)).resolves.toBe(false);
    host.setHealthy(PORT, false);
    await expect(host.healthProbe.isHealthy(PORT, 3000)).resolves.toBe(false);

    expect(host.healthChecks.slice(0, 2)).toEqual([
      { port: PORT, timeoutMs: 2000 },
      { port: PORT, timeoutMs: 3000 },
    ]);
  });
});
