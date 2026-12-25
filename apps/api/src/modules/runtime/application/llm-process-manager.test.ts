import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { type CapturingLogger, createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { FakeLlamaServerHost } from '../../../test-support/fake-llama-server-host.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { createRuntimeLogFile } from '../infrastructure/runtime-log-file.js';
import { createRuntimeProcessRecordFile } from '../infrastructure/runtime-process-record-file.js';
import type { RuntimeLogFile, RuntimeProcessRecordStore } from './llama-server-ports.js';
import { LlmProcessManager } from './llm-process-manager.js';
import { RuntimeBinaryMissingError } from './runtime-errors.js';
import type { RuntimeStartConfig } from './runtime-process.js';

const DETACHED_PID = 2_147_483_647;
const PORT = 59_999;
const RECONNECT_CHECK = { port: PORT, timeoutMs: 3000 };
const POLL_CHECK = { port: PORT, timeoutMs: 2000 };

describe('LlmProcessManager', () => {
  const dataRoot = useTemporaryDataRoot();
  let config: RuntimeStartConfig;
  let host: FakeLlamaServerHost;
  let logs: CapturingLogger;
  let processRecord: RuntimeProcessRecordStore;

  function recordPath(): string {
    return path.join(dataRoot(), '.llm-server.json');
  }

  function executablePath(): string {
    return path.join(path.dirname(dataRoot()), 'bin', 'llama-server');
  }

  function createManager({
    binaryFound = true,
    logFile = createRuntimeLogFile({
      filePath: path.join(dataRoot(), 'logs', 'llm-server.log'),
      logger: logs.logger,
    }),
  }: {
    readonly binaryFound?: boolean;
    readonly logFile?: RuntimeLogFile;
  } = {}): LlmProcessManager {
    const projectRoot = path.dirname(dataRoot());
    const manager = new LlmProcessManager({
      binaryLocator: {
        locate: () => (binaryFound ? { executablePath: executablePath(), runtimeRoot: projectRoot } : null),
      },
      host,
      logFile,
      logger: logs.logger,
      processRecord,
      projectRoot,
    });
    onTestFinished(() => manager.dispose());

    return manager;
  }

  function launchedPid(launch = 0): number {
    const pid = host.launches[launch]?.pid;

    if (typeof pid !== 'number') {
      throw new Error(`The manager made no launch number ${launch} that has a PID.`);
    }

    return pid;
  }

  function detachedRecord(): Record<string, unknown> {
    return { pid: DETACHED_PID, port: PORT, model: 'model.gguf', modelPath: path.join(dataRoot(), 'model.gguf') };
  }

  async function leaveDetachedServer(record: Record<string, unknown> = detachedRecord()): Promise<void> {
    await fs.writeFile(recordPath(), JSON.stringify(record), 'utf8');
    host.alive.add(DETACHED_PID);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    host = new FakeLlamaServerHost();
    logs = createCapturingLogger();
    processRecord = createRuntimeProcessRecordFile({ filePath: recordPath(), logger: logs.logger });
    config = {
      contextSize: 2048,
      flashAttention: false,
      gpuLayers: 0,
      modelName: 'Гемма/Модель-gemma4.gguf',
      modelPath: path.join(dataRoot(), 'Гемма', 'Модель-gemma4.gguf'),
      port: PORT,
      threads: 0,
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('launches llama-server with the model, projector, flash-attention and thread arguments', async () => {
    const mmprojPath = path.join(dataRoot(), 'Гемма', 'mmproj-Модель.gguf');

    await createManager().start({ ...config, flashAttention: true, gpuLayers: 99, mmprojPath, threads: 6 });

    expect(host.launches).toEqual([
      {
        args: [
          ...['-m', config.modelPath, '-ngl', '99', '-c', '2048', '--host', '127.0.0.1', '--port', String(PORT)],
          ...['--mmproj', mmprojPath, '-fa', 'on', '--threads', '6'],
        ],
        executablePath: executablePath(),
        pid: launchedPid(),
      },
    ]);
  });

  it('launches nothing without a llama-server binary', async () => {
    const manager = createManager({ binaryFound: false });

    await expect(manager.start(config)).rejects.toBeInstanceOf(RuntimeBinaryMissingError);

    expect(host.launches).toEqual([]);
    expect(manager.getState()).toMatchObject({ status: 'idle', pid: null });
  });

  it('records the launched server, so the next API process finds it', async () => {
    await createManager().start(config);

    expect(processRecord.read()).toEqual({
      launchConfig: { contextSize: 2048, flashAttention: false, gpuLayers: 0, threads: 0 },
      mmprojPath: null,
      model: config.modelName,
      modelPath: config.modelPath,
      pid: launchedPid(),
      port: PORT,
    });
  });

  it('reports running once /health answers ok', async () => {
    const manager = createManager();

    await manager.start(config);
    const settled = manager.waitUntilSettled();
    await vi.advanceTimersByTimeAsync(500);
    expect(host.healthChecks).toEqual([POLL_CHECK]);
    expect(manager.getState()).toMatchObject({ status: 'starting', pid: launchedPid() });

    host.setHealthy(PORT, true);
    await vi.advanceTimersByTimeAsync(500);

    await expect(settled).resolves.toMatchObject({ status: 'running' });
    expect(manager.getState()).toMatchObject({
      error: null,
      model: config.modelName,
      pid: launchedPid(),
      port: PORT,
      status: 'running',
    });

    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(host.healthChecks).toEqual([POLL_CHECK, POLL_CHECK]);
    expect(manager.getState()).toMatchObject({ status: 'running' });
  });

  it('stops its own child and returns to idle', async () => {
    const manager = createManager();

    await manager.start(config);
    await manager.stop();

    expect(host.terminations).toEqual([launchedPid()]);
    expect(host.forcedKills).toEqual([]);
    expect(host.kills).toEqual([]);
    expect(processRecord.read()).toBeNull();
    expect(manager.getState()).toMatchObject({ status: 'idle', pid: null });
  });

  it('force-kills its own child when it still runs five seconds after the stop', async () => {
    const manager = createManager();
    await manager.start(config);
    host.ignoreTermination(launchedPid());

    const stopping = manager.stop();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(host.forcedKills).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await stopping;

    expect(host.forcedKills).toEqual([launchedPid()]);
    expect(manager.getState()).toMatchObject({ status: 'idle', pid: null });
    expect(processRecord.read()).toBeNull();
  });

  describe('a stop that takes time', () => {
    function answerOf(answer: Promise<unknown>): () => boolean {
      let answered = false;
      void answer.then(() => {
        answered = true;
      });

      return () => answered;
    }

    it('answers a stop within 5 seconds when the child survives every signal, and says it is stopping', async () => {
      const manager = createManager();
      await manager.start(config);
      host.surviveKills(launchedPid());

      const answered = answerOf(manager.stop());
      await vi.advanceTimersByTimeAsync(4_999);
      expect(answered()).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      expect(answered()).toBe(true);
      expect(manager.getState()).toMatchObject({
        error: null,
        modelPath: config.modelPath,
        pid: launchedPid(),
        status: 'stopping',
      });
    });

    it('reports stopping, not running, until the stopped child exits, though the PID file still names it', async () => {
      const manager = createManager();
      host.setHealthy(PORT, true);
      await manager.start(config);
      await vi.advanceTimersByTimeAsync(500);
      expect(manager.getState()).toMatchObject({ status: 'running' });
      host.ignoreTermination(launchedPid());

      const stopping = manager.stop();
      const settled = answerOf(manager.waitUntilSettled());
      await vi.advanceTimersByTimeAsync(3_000);

      expect(processRecord.read()).toMatchObject({ pid: launchedPid() });
      expect(manager.getState()).toMatchObject({ pid: launchedPid(), status: 'stopping' });
      expect(manager.getVisionProjectorPath()).toBeNull();
      expect(settled()).toBe(false);

      host.exit(launchedPid(), 0);
      await stopping;

      expect(settled()).toBe(true);
      expect(manager.getState()).toMatchObject({ pid: null, status: 'idle' });
    });

    it('holds a wait begun after the stop answered until the stop has ended', async () => {
      const manager = createManager();
      await manager.start(config);
      host.surviveKills(launchedPid());

      const stopping = manager.stop();
      await vi.advanceTimersByTimeAsync(5_000);
      await stopping;
      const settled = manager.waitUntilSettled();
      const isSettled = answerOf(settled);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(isSettled()).toBe(false);
      host.exit(launchedPid(), null);

      await expect(settled).resolves.toMatchObject({ pid: null, status: 'idle' });
    });

    it('holds a wait on the stop of an adopted server until its process is gone', async () => {
      await leaveDetachedServer();
      host.setHealthy(PORT, true);
      host.surviveKills(DETACHED_PID);
      const manager = createManager();
      await manager.reconnect();

      const stopping = manager.stop();
      const settled = manager.waitUntilSettled();
      const isSettled = answerOf(settled);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(manager.getState()).toMatchObject({ pid: DETACHED_PID, status: 'stopping' });
      expect(isSettled()).toBe(false);

      host.alive.delete(DETACHED_PID);
      await vi.advanceTimersByTimeAsync(100);
      await stopping;

      await expect(settled).resolves.toMatchObject({ error: null, pid: null, status: 'idle' });
      expect(processRecord.read()).toBeNull();
    });

    it('joins a stop already in progress instead of signalling the process again', async () => {
      const manager = createManager();
      await manager.start(config);
      host.ignoreTermination(launchedPid());

      const first = manager.stop();
      await vi.advanceTimersByTimeAsync(1_000);
      const second = manager.stop();
      host.exit(launchedPid(), 0);
      await Promise.all([first, second]);

      expect(host.terminations).toEqual([launchedPid()]);
      expect(manager.getState()).toMatchObject({ status: 'idle' });
    });

    it('launches the next model only once the stop that already answered has ended, so two never share the port', async () => {
      const manager = createManager();
      await manager.start(config);
      host.surviveKills(launchedPid());
      const stopping = manager.stop();
      await vi.advanceTimersByTimeAsync(5_000);
      await stopping;

      const starting = manager.start(config);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(host.launches).toHaveLength(1);
      host.exit(launchedPid(), null);
      await starting;

      expect(host.launches).toHaveLength(2);
      expect(manager.getState()).toMatchObject({ pid: launchedPid(1), status: 'starting' });
    });

    it('leaves the server and its record for the next API process when it is disposed during the stop', async () => {
      const manager = createManager();
      await manager.start(config);
      host.ignoreTermination(launchedPid());

      const stopping = manager.stop();
      const settled = manager.waitUntilSettled();
      manager.dispose();
      await stopping;
      await vi.advanceTimersByTimeAsync(60_000);

      await expect(settled).resolves.toMatchObject({ status: 'stopping' });
      expect(host.forcedKills).toEqual([]);
      expect(host.alive.has(launchedPid())).toBe(true);
      expect(processRecord.read()).toMatchObject({ pid: launchedPid() });
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('a stop that fails', () => {
    const stopError = (pid: number) => `Не удалось остановить llama-server (процесс ${pid})`;

    async function failToStopChild(manager: LlmProcessManager): Promise<void> {
      await manager.start(config);
      host.surviveKills(launchedPid());
      const stopping = manager.stop();
      await vi.advanceTimersByTimeAsync(8_000);
      await stopping;
    }

    it('reports an error, not idle, and keeps tracking the child and its record', async () => {
      const manager = createManager();

      await failToStopChild(manager);

      expect(host.forcedKills).toEqual([launchedPid()]);
      expect(manager.getState()).toMatchObject({
        error: stopError(launchedPid()),
        modelPath: config.modelPath,
        pid: launchedPid(),
        status: 'error',
      });
      expect(processRecord.read()).toMatchObject({ pid: launchedPid() });
      expect(logs.lines).toEqual([
        expect.objectContaining({ error: stopError(launchedPid()), level: 'warn', pid: launchedPid() }),
      ]);
    });

    it('signals the same process again on the next stop', async () => {
      const manager = createManager();
      await failToStopChild(manager);
      host.allowKills(launchedPid());

      await manager.stop();

      expect(host.terminations).toEqual([launchedPid(), launchedPid()]);
      expect(manager.getState()).toMatchObject({ error: null, pid: null, status: 'idle' });
      expect(processRecord.read()).toBeNull();
    });

    it('launches nothing beside a server it could not stop, and reports that server', async () => {
      const manager = createManager();
      await failToStopChild(manager);

      const starting = manager.start({ ...config, modelName: 'Другая.gguf', modelPath: 'Другая.gguf' });
      await vi.advanceTimersByTimeAsync(8_000);
      await starting;

      expect(host.launches).toHaveLength(1);
      expect(manager.getState()).toMatchObject({
        error: stopError(launchedPid()),
        model: config.modelName,
        pid: launchedPid(),
        status: 'error',
      });
    });

    it('keeps an adopted server tracked when its kill rejects, then signals it again', async () => {
      await leaveDetachedServer();
      const manager = createManager();
      await manager.reconnect();
      const kill = vi.spyOn(host.processControl, 'kill').mockRejectedValueOnce(new Error('Отказано в доступе'));

      const stopping = manager.stop();
      await vi.advanceTimersByTimeAsync(3_000);
      await stopping;

      expect(manager.getState()).toMatchObject({ error: stopError(DETACHED_PID), pid: DETACHED_PID, status: 'error' });
      expect(processRecord.read()).toMatchObject({ pid: DETACHED_PID });

      await manager.stop();

      expect(kill.mock.calls).toEqual([[DETACHED_PID], [DETACHED_PID]]);
      expect(manager.getState()).toMatchObject({ pid: null, status: 'idle' });
    });

    it('does not take a signal the child refused for a launch that failed', async () => {
      const manager = createManager();
      await manager.start(config);

      host.reportSignalError(launchedPid(), 'kill EPERM');

      expect(manager.getState()).toMatchObject({ error: null, pid: launchedPid(), status: 'starting' });
      expect(processRecord.read()).toMatchObject({ pid: launchedPid() });
    });

    it('drops the process it could not stop once that exits, and keeps the message', async () => {
      const manager = createManager();
      await failToStopChild(manager);

      host.exit(launchedPid(), null);

      expect(manager.getState()).toMatchObject({ error: stopError(launchedPid()), pid: null, status: 'error' });
      expect(processRecord.read()).toBeNull();
    });
  });

  it('reports a launch the operating system refused as an error, with no process to track', async () => {
    host.failNextLaunch('spawn EACCES');
    const manager = createManager();

    await manager.start(config);

    expect(manager.getState()).toMatchObject({
      error: 'Не удалось запустить llama-server: spawn EACCES',
      modelPath: config.modelPath,
      pid: null,
      status: 'error',
    });
    expect(processRecord.read()).toBeNull();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(host.healthChecks).toEqual([]);
  });

  it('reports a launch that throws as an error too, instead of staying in starting', async () => {
    vi.spyOn(host.launcher, 'launch').mockImplementation(() => {
      throw new Error('spawn UNKNOWN');
    });
    const manager = createManager();

    await manager.start(config);

    expect(manager.getState()).toMatchObject({
      error: 'Не удалось запустить llama-server: spawn UNKNOWN',
      pid: null,
      status: 'error',
    });
  });

  it('keeps the next launch when the refusal of the one before it arrives late', async () => {
    host.failNextLaunch('spawn EACCES');
    const manager = createManager();

    await Promise.all([manager.start(config), manager.start(config)]);

    expect(host.launches).toHaveLength(2);
    expect(manager.getState()).toMatchObject({ error: null, pid: launchedPid(1), status: 'starting' });
  });

  it('keeps the last hundred lines the server printed, marking those of stderr', async () => {
    const manager = createManager();
    await manager.start(config);

    host.emitOutput(launchedPid(), 'вытеснена');
    host.emitOutput(launchedPid(), 'warming up the model', 'stderr');
    for (let line = 2; line <= 100; line += 1) {
      host.emitOutput(launchedPid(), `строка ${line}`);
    }

    const lines = manager.getLogs();
    expect(lines).toHaveLength(100);
    expect(lines[0]).toBe('[stderr] warming up the model');
    expect(lines[99]).toBe('строка 100');
  });

  it('re-attaches to a llama-server left by a previous API process only when asked, never on construction', async () => {
    await leaveDetachedServer();
    host.setHealthy(PORT, true);

    const manager = createManager();

    expect(host.healthChecks).toEqual([]);

    await manager.reconnect();

    expect(host.healthChecks).toEqual([RECONNECT_CHECK]);
    expect(host.launches).toEqual([]);
    expect(host.kills).toEqual([]);
    expect(manager.getState()).toMatchObject({ status: 'running', pid: DETACHED_PID });
  });

  it('reports an adopted llama-server under the name it is given, whatever name its record holds', async () => {
    await leaveDetachedServer();
    const modelPath = path.join(dataRoot(), 'model.gguf');
    host.setHealthy(PORT, true);
    const manager = createManager();
    await manager.reconnect();
    expect(manager.getState()).toMatchObject({ model: 'model.gguf', status: 'running' });

    manager.renameModel(path.join(dataRoot(), 'Другая.gguf'), 'Другая.gguf');
    expect(manager.getState()).toMatchObject({ model: 'model.gguf', modelPath });

    manager.renameModel(modelPath, 'Автор/model.gguf');
    expect(manager.getState()).toMatchObject({ model: 'Автор/model.gguf', modelPath, status: 'running' });
  });

  it('reports a model started again under the name of that start, not one it was renamed to before', async () => {
    const manager = createManager();

    await manager.start(config);
    manager.renameModel(config.modelPath, 'Прежняя папка/Модель-gemma4.gguf');
    expect(manager.getState().model).toBe('Прежняя папка/Модель-gemma4.gguf');
    await manager.start(config);

    expect(host.launches).toHaveLength(2);
    expect(manager.getState().model).toBe(config.modelName);
  });

  it('reconnects to nothing and asks nothing when no PID file was left behind', async () => {
    const manager = createManager();

    await manager.reconnect();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(host.healthChecks).toEqual([]);
    expect(manager.getState()).toMatchObject({ status: 'idle', pid: null });
  });

  it('drops the PID file of a llama-server that is gone, without asking for its health', async () => {
    await leaveDetachedServer();
    host.alive.delete(DETACHED_PID);
    const manager = createManager();

    await manager.reconnect();

    expect(host.healthChecks).toEqual([]);
    expect(processRecord.read()).toBeNull();
    expect(manager.getState()).toMatchObject({ status: 'idle', pid: null });
  });

  it('stops polling the health of a starting server once disposed, without stopping the server', async () => {
    const manager = createManager();

    await manager.start(config);
    manager.dispose();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(host.healthChecks).toEqual([]);
    expect(host.terminations).toEqual([]);
    expect(host.kills).toEqual([]);
    expect(host.alive.has(launchedPid())).toBe(true);
    expect(manager.getState()).toMatchObject({ status: 'starting', pid: launchedPid() });
  });

  it('arms no health poll after disposal, even when a reconnect finishes later', async () => {
    await leaveDetachedServer();
    const manager = createManager();

    const reconnecting = manager.reconnect();
    manager.dispose();
    await reconnecting;
    await vi.advanceTimersByTimeAsync(5_000);

    expect(host.healthChecks).toEqual([RECONNECT_CHECK]);
  });

  it('stops a llama-server left by a previous API process before starting another, which would otherwise be orphaned', async () => {
    await leaveDetachedServer();
    const launchesAtKill: number[] = [];
    vi.spyOn(host.processControl, 'kill').mockImplementation(async (pid) => {
      launchesAtKill.push(host.launches.length);
      host.alive.delete(pid);
    });

    await createManager().start(config);

    expect(launchesAtKill).toEqual([0]);
    expect(host.alive.has(DETACHED_PID)).toBe(false);
    expect(processRecord.read()).toMatchObject({ pid: launchedPid() });
  });

  it('reports an adopted llama-server that died as an error and drops its record', async () => {
    await leaveDetachedServer();
    host.setHealthy(PORT, true);
    const manager = createManager();
    await manager.reconnect();

    host.alive.delete(DETACHED_PID);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(manager.getState()).toMatchObject({ model: 'model.gguf', pid: null, status: 'error' });
    expect(processRecord.read()).toBeNull();
    host.alive.add(DETACHED_PID);
    await manager.start(config);

    expect(logs.lines).toEqual([
      expect.objectContaining({
        error: 'llama-server завершился с кодом неизвестно',
        level: 'warn',
        model: 'model.gguf',
        pid: DETACHED_PID,
      }),
    ]);
    expect(host.kills).toEqual([]);
    expect(processRecord.read()).toMatchObject({ pid: launchedPid() });
  });

  it('answers what it reports from memory: reading the state probes no process and touches no record', async () => {
    await leaveDetachedServer();
    host.setHealthy(PORT, true);
    const manager = createManager();
    await manager.reconnect();
    host.alive.delete(DETACHED_PID);

    expect(manager.getState()).toMatchObject({ pid: DETACHED_PID, status: 'running' });
    expect(processRecord.read()).toMatchObject({ pid: DETACHED_PID });
  });

  it('leaves the model it runs alone when a reconnect comes after a start', async () => {
    const manager = createManager();
    await manager.start(config);

    await manager.reconnect();

    expect(host.healthChecks).toEqual([]);
    expect(manager.getState()).toMatchObject({ pid: launchedPid(), status: 'starting' });
  });

  it('stops watching an adopted server once disposed, and leaves its record', async () => {
    await leaveDetachedServer();
    host.setHealthy(PORT, true);
    const manager = createManager();
    await manager.reconnect();

    manager.dispose();

    expect(vi.getTimerCount()).toBe(0);
    expect(host.kills).toEqual([]);
    expect(processRecord.read()).toMatchObject({ pid: DETACHED_PID });
  });

  it('starts and stops nothing after disposal, so a closing API leaves its server running', async () => {
    const manager = createManager();
    await manager.start(config);
    manager.dispose();

    await manager.stop();
    await manager.start(config);

    expect(host.terminations).toEqual([]);
    expect(host.launches).toHaveLength(1);
  });

  it('stops a llama-server that only the PID file still tracks after an API restart, instead of no-oping', async () => {
    await leaveDetachedServer();

    await createManager().stop();

    expect(host.kills).toEqual([DETACHED_PID]);
    expect(host.alive.has(DETACHED_PID)).toBe(false);
  });

  it('reports a llama-server that exits while loading as an error instead of idle', async () => {
    const manager = createManager();

    await manager.start(config);
    host.exit(launchedPid(), 1);

    expect(manager.getState()).toEqual({
      status: 'error',
      model: 'Гемма/Модель-gemma4.gguf',
      modelPath: config.modelPath,
      error: 'llama-server завершился с кодом 1',
      port: PORT,
      pid: null,
      launchConfig: { contextSize: 2048, flashAttention: false, gpuLayers: 0, threads: 0 },
    });
  });

  it('settles a wait on a starting server with the error state once it exits while loading', async () => {
    const manager = createManager();

    await manager.start(config);
    const settled = manager.waitUntilSettled();
    host.exit(launchedPid(), 1);

    await expect(settled).resolves.toMatchObject({ error: 'llama-server завершился с кодом 1', status: 'error' });
  });

  describe('a model still loading after five minutes', () => {
    const startupTimeoutError =
      'Модель не загрузилась за 5 мин и была остановлена. Возможно, не хватает оперативной или видеопамяти.';

    it('is stopped and keeps the reason on screen, not a plain idle', async () => {
      const manager = createManager();

      await manager.start(config);
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000 - 1_000);
      expect(manager.getState()).toMatchObject({ status: 'starting' });

      await vi.advanceTimersByTimeAsync(1_000);

      expect(host.terminations).toEqual([launchedPid()]);
      expect(host.alive.has(launchedPid())).toBe(false);
      expect(manager.getState()).toEqual({
        status: 'error',
        model: 'Гемма/Модель-gemma4.gguf',
        modelPath: config.modelPath,
        error: startupTimeoutError,
        port: PORT,
        pid: null,
        launchConfig: { contextSize: 2048, flashAttention: false, gpuLayers: 0, threads: 0 },
      });
    });

    it('settles a wait on the start with this launch and the timeout, so a context apply can roll back, though a PID file names the server being stopped', async () => {
      const manager = createManager();

      await manager.start(config);
      const settled = manager.waitUntilSettled();
      expect(processRecord.read()).toMatchObject({ pid: launchedPid() });
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);

      await expect(settled).resolves.toMatchObject({
        error: startupTimeoutError,
        modelPath: config.modelPath,
        status: 'error',
      });
      expect(manager.getState()).toMatchObject({ error: startupTimeoutError, pid: null, status: 'error' });
    });

    it('ends in idle, not the timeout error, when the user stops it while it is being stopped', async () => {
      const manager = createManager();

      await manager.start(config);
      host.ignoreTermination(launchedPid());
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
      expect(manager.getState()).toMatchObject({ error: startupTimeoutError, pid: launchedPid(), status: 'error' });

      const stopping = manager.stop();
      expect(host.terminations).toEqual([launchedPid()]);
      const settled = manager.waitUntilSettled();
      host.exit(launchedPid(), 0);
      await stopping;

      await expect(settled).resolves.toMatchObject({ error: null, status: 'idle' });
      expect(manager.getState()).toMatchObject({ error: null, status: 'idle' });
    });
  });

  it('settles a wait at once while nothing starts or stops', async () => {
    const manager = createManager();

    await expect(manager.waitUntilSettled()).resolves.toMatchObject({ status: 'idle' });
  });

  it('settles a pending wait when the manager is disposed, so no request hangs on a closing API', async () => {
    const manager = createManager();

    await manager.start(config);
    const settled = manager.waitUntilSettled();
    manager.dispose();

    await expect(settled).resolves.toMatchObject({ status: 'starting' });
  });

  it('clears the previous crash when a model is started again', async () => {
    const manager = createManager();

    await manager.start(config);
    host.exit(launchedPid(), 1);
    await manager.start(config);

    expect(manager.getState()).toMatchObject({ status: 'starting', error: null });
  });

  it('never signals the PID of a crashed llama-server when the next model starts, since the OS may have reused it', async () => {
    const manager = createManager();

    await manager.start(config);
    const crashedPid = launchedPid();
    host.exit(crashedPid, 1);
    host.alive.add(crashedPid);
    await manager.start(config);

    expect(host.kills).toEqual([]);
    expect(host.terminations).toEqual([]);
    expect(host.forcedKills).toEqual([]);
    expect(manager.getState()).toMatchObject({ status: 'starting', pid: launchedPid(1) });
  });

  it('start, stop, start never signals the first PID again, since the OS may have reused it', async () => {
    const manager = createManager();

    await manager.start(config);
    const firstPid = launchedPid();
    await manager.stop();
    host.alive.add(firstPid);
    await manager.start(config);

    expect(host.terminations).toEqual([firstPid]);
    expect(host.forcedKills).toEqual([]);
    expect(host.kills).toEqual([]);
  });

  it('closes the log of a crashed server once the user stops it, not leaving it open until the next launch', async () => {
    const close = vi.fn();
    const manager = createManager({ logFile: { close, open: vi.fn(), readTail: () => [], write: vi.fn() } });
    await manager.start(config);
    host.exit(launchedPid(), 1);
    expect(close).not.toHaveBeenCalled();

    await manager.stop();

    expect(close).toHaveBeenCalled();
  });

  it('returns to idle without the previous crash after stop', async () => {
    const manager = createManager();

    await manager.start(config);
    host.exit(launchedPid(), 1);
    await manager.stop();

    expect(manager.getState()).toEqual({
      status: 'idle',
      model: null,
      modelPath: null,
      error: null,
      port: PORT,
      pid: null,
      launchConfig: null,
    });
  });

  it('reports the launch parameters the server was started with, not the saved ones, which may have changed since', async () => {
    const manager = createManager();

    await manager.start({ ...config, contextSize: 8192, flashAttention: true, gpuLayers: 99, threads: 6 });

    const expected = { contextSize: 8192, flashAttention: true, gpuLayers: 99, threads: 6 };
    expect(manager.getState().launchConfig).toEqual(expected);
    manager.dispose();
    host.setHealthy(PORT, true);
    const nextManager = createManager();
    await nextManager.reconnect();
    expect(nextManager.getState()).toMatchObject({
      status: 'running',
      pid: launchedPid(),
      launchConfig: expected,
    });
  });

  it('reports unknown launch parameters for a llama-server whose PID file predates them, instead of guessing', async () => {
    await leaveDetachedServer();
    host.setHealthy(PORT, true);
    const manager = createManager();

    await manager.reconnect();

    expect(manager.getState()).toMatchObject({ status: 'running', launchConfig: null });
    expect(logs.lines).toEqual([]);
  });

  it('logs a malformed launchConfig in the PID file once and reports it as unknown, since the record is the server fault', async () => {
    await leaveDetachedServer({ ...detachedRecord(), launchConfig: { contextSize: 'восемь тысяч' } });
    host.setHealthy(PORT, true);
    const manager = createManager();

    await manager.reconnect();

    expect(manager.getState()).toMatchObject({ status: 'running', launchConfig: null });
    expect(manager.getState().launchConfig).toBeNull();
    expect(logs.lines).toEqual([expect.objectContaining({ level: 'warn', pid: DETACHED_PID })]);
  });
});
