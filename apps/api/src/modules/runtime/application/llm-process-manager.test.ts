import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { createSerialQueue, type SerialQueue } from '../../../platform/concurrency/serial-queue.js';
import { type CapturingLogger, createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createDeferred } from '../../../test-support/deferred.js';
import { FAKE_PROCESS_START_TIME, FakeLlamaServerHost } from '../../../test-support/fake-llama-server-host.js';
import { InMemoryProcessRecord } from '../../../test-support/in-memory-process-record.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { createRuntimeLogTail } from '../infrastructure/runtime-log-tail.js';
import type { RuntimeProcessRecord } from './llama-server-ports.js';
import { LlmProcessManager } from './llm-process-manager.js';
import { RuntimeBinaryMissingError, RuntimeLogNotWrittenError } from './runtime-errors.js';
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
  let processRecord: InMemoryProcessRecord;
  let turns: SerialQueue;

  function executablePath(): string {
    return path.join(path.dirname(dataRoot()), 'bin', 'llama-server');
  }

  function logPath(): string {
    return path.join(dataRoot(), 'logs', 'llm-server.log');
  }

  async function leaveLog(text: string): Promise<void> {
    await fs.mkdir(path.dirname(logPath()), { recursive: true });
    await fs.writeFile(logPath(), text, 'utf8');
  }

  function createManager({ binaryFound = true }: { readonly binaryFound?: boolean } = {}): LlmProcessManager {
    const projectRoot = path.dirname(dataRoot());
    const manager = new LlmProcessManager({
      binaryLocator: {
        locate: () => (binaryFound ? { executablePath: executablePath(), runtimeRoot: projectRoot } : null),
      },
      host,
      logger: logs.logger,
      logTail: createRuntimeLogTail({ filePath: logPath() }),
      platform: 'linux',
      processRecord,
      projectRoot,
    });
    onTestFinished(() => manager.dispose());

    return manager;
  }

  function detachedRecord(): RuntimeProcessRecord {
    return {
      executablePath: executablePath(),
      mmprojPath: null,
      model: 'model.gguf',
      modelPath: path.join(dataRoot(), 'model.gguf'),
      pid: DETACHED_PID,
      port: PORT,
      processStartTime: FAKE_PROCESS_START_TIME,
    };
  }

  function legacyRecord(): RuntimeProcessRecord {
    return { ...detachedRecord(), executablePath: null, processStartTime: null };
  }

  function leaveDetachedServer(record: RuntimeProcessRecord = detachedRecord()): void {
    processRecord.leave(record);
    host.leaveRunning(DETACHED_PID, executablePath());
  }

  beforeEach(() => {
    vi.useFakeTimers();
    host = new FakeLlamaServerHost();
    logs = createCapturingLogger();
    processRecord = new InMemoryProcessRecord();
    turns = createSerialQueue();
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
        pid: host.launchedPid(),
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
      executablePath: executablePath(),
      launchConfig: { contextSize: 2048, flashAttention: false, gpuLayers: 0, threads: 0 },
      mmprojPath: null,
      model: config.modelName,
      modelPath: config.modelPath,
      pid: host.launchedPid(),
      port: PORT,
      processStartTime: FAKE_PROCESS_START_TIME,
    });
  });

  it('reports running once /health answers ok', async () => {
    const manager = createManager();

    await manager.start(config);
    const settled = manager.waitUntilSettled();
    await vi.advanceTimersByTimeAsync(500);
    expect(host.healthChecks).toEqual([POLL_CHECK]);
    expect(manager.getState()).toMatchObject({ status: 'starting', pid: host.launchedPid() });

    host.setHealthy(PORT, true);
    await vi.advanceTimersByTimeAsync(500);

    await expect(settled).resolves.toMatchObject({ status: 'running' });
    expect(manager.getState()).toMatchObject({
      error: null,
      model: config.modelName,
      pid: host.launchedPid(),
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
    await manager.stop(turns);

    expect(host.terminations).toEqual([host.launchedPid()]);
    expect(host.forcedKills).toEqual([]);
    expect(host.kills).toEqual([]);
    expect(processRecord.read()).toBeNull();
    expect(manager.getState()).toMatchObject({ status: 'idle', pid: null });
  });

  it('force-kills its own child when it still runs five seconds after the stop', async () => {
    const manager = createManager();
    await manager.start(config);
    host.ignoreTermination(host.launchedPid());

    const stopping = manager.stop(turns);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(host.forcedKills).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await stopping;

    expect(host.forcedKills).toEqual([host.launchedPid()]);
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
      host.surviveKills(host.launchedPid());

      const answered = answerOf(manager.stop(turns));
      await vi.advanceTimersByTimeAsync(4_999);
      expect(answered()).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      expect(answered()).toBe(true);
      expect(manager.getState()).toMatchObject({
        error: null,
        modelPath: config.modelPath,
        pid: host.launchedPid(),
        status: 'stopping',
      });
    });

    it('reports stopping, not running, until the stopped child exits, though the PID file still names it', async () => {
      const manager = createManager();
      host.setHealthy(PORT, true);
      await manager.start(config);
      await vi.advanceTimersByTimeAsync(500);
      expect(manager.getState()).toMatchObject({ status: 'running' });
      host.ignoreTermination(host.launchedPid());

      const stopping = manager.stop(turns);
      await vi.advanceTimersByTimeAsync(0);
      const settled = answerOf(manager.waitUntilSettled());
      await vi.advanceTimersByTimeAsync(3_000);

      expect(processRecord.read()).toMatchObject({ pid: host.launchedPid() });
      expect(manager.getState()).toMatchObject({ pid: host.launchedPid(), status: 'stopping' });
      expect(manager.getVisionProjectorPath()).toBeNull();
      expect(settled()).toBe(false);

      host.exit(host.launchedPid(), 0);
      await stopping;

      expect(settled()).toBe(true);
      expect(manager.getState()).toMatchObject({ pid: null, status: 'idle' });
    });

    it('holds a wait begun after the stop answered until the stop has ended', async () => {
      const manager = createManager();
      await manager.start(config);
      host.surviveKills(host.launchedPid());

      const stopping = manager.stop(turns);
      await vi.advanceTimersByTimeAsync(5_000);
      await stopping;
      const settled = manager.waitUntilSettled();
      const isSettled = answerOf(settled);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(isSettled()).toBe(false);
      host.exit(host.launchedPid(), null);

      await expect(settled).resolves.toMatchObject({ pid: null, status: 'idle' });
    });

    it('holds a wait on the stop of an adopted server until its process is gone', async () => {
      leaveDetachedServer();
      host.setHealthy(PORT, true);
      host.surviveKills(DETACHED_PID);
      const manager = createManager();
      await manager.reconnect();

      const stopping = manager.stop(turns);
      await vi.advanceTimersByTimeAsync(0);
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
      host.ignoreTermination(host.launchedPid());

      const first = manager.stop(turns);
      await vi.advanceTimersByTimeAsync(1_000);
      const second = manager.stop(turns);
      host.exit(host.launchedPid(), 0);
      await Promise.all([first, second]);

      expect(host.terminations).toEqual([host.launchedPid()]);
      expect(manager.getState()).toMatchObject({ status: 'idle' });
    });

    it('launches the next model only once the stop that already answered has ended, so two never share the port', async () => {
      const manager = createManager();
      await manager.start(config);
      host.surviveKills(host.launchedPid());
      const stopping = manager.stop(turns);
      await vi.advanceTimersByTimeAsync(5_000);
      await stopping;

      const starting = manager.start(config);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(host.launches).toHaveLength(1);
      host.exit(host.launchedPid(), null);
      await starting;

      expect(host.launches).toHaveLength(2);
      expect(manager.getState()).toMatchObject({ pid: host.launchedPid(1), status: 'starting' });
    });

    it('leaves the server and its record for the next API process when it is disposed during the stop', async () => {
      const manager = createManager();
      await manager.start(config);
      host.ignoreTermination(host.launchedPid());

      const stopping = manager.stop(turns);
      await vi.advanceTimersByTimeAsync(0);
      const settled = manager.waitUntilSettled();
      manager.dispose();
      await stopping;
      await vi.advanceTimersByTimeAsync(60_000);

      await expect(settled).resolves.toMatchObject({ status: 'stopping' });
      expect(host.forcedKills).toEqual([]);
      expect(host.alive.has(host.launchedPid())).toBe(true);
      expect(processRecord.read()).toMatchObject({ pid: host.launchedPid() });
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('a stop that fails', () => {
    const stopError = (pid: number) => `Не удалось остановить llama-server (процесс ${pid})`;

    async function failToStopChild(manager: LlmProcessManager): Promise<void> {
      await manager.start(config);
      host.surviveKills(host.launchedPid());
      const stopping = manager.stop(turns);
      await vi.advanceTimersByTimeAsync(8_000);
      await stopping;
    }

    it('reports an error, not idle, and keeps tracking the child and its record', async () => {
      const manager = createManager();

      await failToStopChild(manager);

      expect(host.forcedKills).toEqual([host.launchedPid()]);
      expect(manager.getState()).toMatchObject({
        error: stopError(host.launchedPid()),
        modelPath: config.modelPath,
        pid: host.launchedPid(),
        status: 'error',
      });
      expect(processRecord.read()).toMatchObject({ pid: host.launchedPid() });
      expect(logs.lines).toEqual([
        expect.objectContaining({ error: stopError(host.launchedPid()), level: 'warn', pid: host.launchedPid() }),
      ]);
    });

    it('signals the same process again on the next stop', async () => {
      const manager = createManager();
      await failToStopChild(manager);
      host.allowKills(host.launchedPid());

      await manager.stop(turns);

      expect(host.terminations).toEqual([host.launchedPid(), host.launchedPid()]);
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
        error: stopError(host.launchedPid()),
        model: config.modelName,
        pid: host.launchedPid(),
        status: 'error',
      });
    });

    it('keeps an adopted server tracked when its kill rejects, then signals it again', async () => {
      leaveDetachedServer();
      const manager = createManager();
      await manager.reconnect();
      const kill = vi.spyOn(host.processControl, 'kill').mockRejectedValueOnce(new Error('Отказано в доступе'));

      const stopping = manager.stop(turns);
      await vi.advanceTimersByTimeAsync(3_000);
      await stopping;

      expect(manager.getState()).toMatchObject({ error: stopError(DETACHED_PID), pid: DETACHED_PID, status: 'error' });
      expect(processRecord.read()).toMatchObject({ pid: DETACHED_PID });

      await manager.stop(turns);

      expect(kill.mock.calls).toEqual([[DETACHED_PID], [DETACHED_PID]]);
      expect(manager.getState()).toMatchObject({ pid: null, status: 'idle' });
    });

    it('does not take a signal the child refused for a launch that failed', async () => {
      const manager = createManager();
      await manager.start(config);

      host.reportSignalError(host.launchedPid(), 'kill EPERM');

      expect(manager.getState()).toMatchObject({ error: null, pid: host.launchedPid(), status: 'starting' });
      expect(processRecord.read()).toMatchObject({ pid: host.launchedPid() });
    });

    it('drops the process it could not stop once that exits, and keeps the message', async () => {
      const manager = createManager();
      await failToStopChild(manager);

      host.exit(host.launchedPid(), null);

      expect(manager.getState()).toMatchObject({ error: stopError(host.launchedPid()), pid: null, status: 'error' });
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
    expect(manager.getState()).toMatchObject({ error: null, pid: host.launchedPid(1), status: 'starting' });
  });

  it('gives the last hundred lines of the log llama-server writes', async () => {
    const manager = createManager();
    await manager.start(config);
    await leaveLog(Array.from({ length: 101 }, (_, line) => `строка ${line}\n`).join(''));

    const lines = await manager.getLogs();

    expect(lines).toHaveLength(100);
    expect([lines[0], lines[99]]).toEqual(['строка 1', 'строка 100']);
  });

  it('goes on giving the log of a server it adopted from the previous API process', async () => {
    leaveDetachedServer();
    await leaveLog('загружена до перезапуска API\n');
    const manager = createManager();
    await manager.reconnect();
    await fs.appendFile(logPath(), 'ответила после него\n', 'utf8');

    await expect(manager.getLogs()).resolves.toEqual(['загружена до перезапуска API', 'ответила после него']);
  });

  it('runs a model whose log cannot be opened, and says so instead of giving the log of the run before it', async () => {
    const lockedLog = new RuntimeLogNotWrittenError(logPath(), { cause: new Error('EBUSY: resource busy or locked') });
    await leaveLog('строка прошлого запуска\n');
    host.setHealthy(PORT, true);
    host.launchNextWithoutLog(lockedLog);
    const manager = createManager();

    await manager.start(config);
    await vi.advanceTimersByTimeAsync(500);

    expect(manager.getState()).toMatchObject({ error: null, status: 'running' });
    await expect(manager.getLogs()).rejects.toBe(lockedLog);
    expect(logs.lines).toContainEqual(
      expect.objectContaining({
        err: expect.objectContaining({ message: expect.stringContaining('EBUSY: resource busy or locked') }),
        level: 'warn',
        msg: 'llm-process: llama-server runs without a log file',
      }),
    );
  });

  it('gives the log again once a later launch writes one', async () => {
    host.launchNextWithoutLog(new RuntimeLogNotWrittenError(logPath()));
    const manager = createManager();
    await manager.start(config);
    await manager.start({ ...config, contextSize: 4096 });
    await leaveLog('снова пишется\n');

    expect(host.launches).toHaveLength(2);
    await expect(manager.getLogs()).resolves.toEqual(['снова пишется']);
  });

  it('re-attaches to a llama-server left by a previous API process only when asked, never on construction', async () => {
    leaveDetachedServer();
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
    leaveDetachedServer();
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

  describe('a start with the settings of the server it already has', () => {
    it.each([
      ['still loads', false],
      ['runs', true],
    ])('changes nothing while that server %s', async (_case, healthy) => {
      const manager = createManager();
      host.setHealthy(PORT, healthy);
      await manager.start(config);
      await vi.advanceTimersByTimeAsync(500);
      const before = manager.getState();

      await manager.start({ ...config, mmprojPath: undefined });

      expect(before.status).toBe(healthy ? 'running' : 'starting');
      expect(manager.getState()).toEqual(before);
      expect(host.launches).toHaveLength(1);
      expect(host.terminations).toEqual([]);
    });

    it('does not give a model that hangs while loading more than its five minutes', async () => {
      const manager = createManager();
      await manager.start(config);
      await vi.advanceTimersByTimeAsync(4 * 60 * 1000);

      await manager.start(config);
      await vi.advanceTimersByTimeAsync(60 * 1000);

      expect(manager.getState()).toMatchObject({ pid: null, status: 'error' });
    });

    it('takes the name of that start, since another name alone is not another launch', async () => {
      const manager = createManager();
      await manager.start(config);
      manager.renameModel(config.modelPath, 'Прежняя папка/Модель-gemma4.gguf');
      expect(manager.getState().model).toBe('Прежняя папка/Модель-gemma4.gguf');

      await manager.start(config);

      expect(host.launches).toHaveLength(1);
      expect(manager.getState().model).toBe(config.modelName);
    });

    it.each<[string, Partial<RuntimeStartConfig>]>([
      ['context', { contextSize: 4096 }],
      ['GPU layers', { gpuLayers: 99 }],
      ['flash attention', { flashAttention: true }],
      ['threads', { threads: 6 }],
      ['port', { port: PORT - 1 }],
      ['projector', { mmprojPath: 'mmproj-F16.gguf' }],
      ['model', { modelPath: 'Другая.gguf' }],
    ])('relaunches for another %s', async (_field, change) => {
      const manager = createManager();
      await manager.start(config);

      await manager.start({ ...config, ...change });

      expect(host.terminations).toEqual([host.launchedPid()]);
      expect(manager.getState()).toMatchObject({ pid: host.launchedPid(1), status: 'starting' });
    });

    it('relaunches once the server has crashed', async () => {
      const manager = createManager();
      await manager.start(config);
      host.exit(host.launchedPid(), 1);

      await manager.start(config);

      expect(host.launches).toHaveLength(2);
    });

    it('signals a server that survived its stop again instead of taking it for a running one', async () => {
      const manager = createManager();
      await manager.start(config);
      host.surviveKills(host.launchedPid());
      const stopping = manager.stop(turns);
      await vi.advanceTimersByTimeAsync(8_000);
      await stopping;
      host.allowKills(host.launchedPid());

      await manager.start(config);

      expect(host.terminations).toEqual([host.launchedPid(), host.launchedPid()]);
      expect(manager.getState()).toMatchObject({ pid: host.launchedPid(1), status: 'starting' });
    });

    it('waits for the kill of a startup timeout and launches only once the old process is gone', async () => {
      const manager = createManager();
      await manager.start(config);
      host.ignoreTermination(host.launchedPid());
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);

      const starting = manager.start(config);
      await vi.advanceTimersByTimeAsync(4_999);
      expect(host.launches).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      await starting;

      expect(host.alive.has(host.launchedPid())).toBe(false);
      expect(host.terminations).toEqual([host.launchedPid()]);
      expect(manager.getState()).toMatchObject({ error: null, pid: host.launchedPid(1), status: 'starting' });
    });

    describe('left by a previous API process', () => {
      function recordedStart(): RuntimeProcessRecord {
        return {
          ...detachedRecord(),
          launchConfig: { contextSize: 2048, flashAttention: false, gpuLayers: 0, threads: 0 },
          model: config.modelName,
          modelPath: config.modelPath,
        };
      }

      it('adopts that server and follows its loading, when the start comes before any reconnect', async () => {
        leaveDetachedServer(recordedStart());
        const manager = createManager();

        await manager.start(config);
        expect(manager.getState()).toMatchObject({ pid: DETACHED_PID, status: 'starting' });
        host.setHealthy(PORT, true);
        await vi.advanceTimersByTimeAsync(500);

        expect(manager.getState()).toMatchObject({ pid: DETACHED_PID, status: 'running' });
        expect(host.identityChecks).toEqual([DETACHED_PID]);
        expect(host.kills).toEqual([]);
        expect(host.launches).toEqual([]);
      });

      it('launches when that server is gone, though its death has not been noticed yet', async () => {
        leaveDetachedServer(recordedStart());
        host.setHealthy(PORT, true);
        const manager = createManager();
        await manager.reconnect();
        host.alive.delete(DETACHED_PID);
        expect(manager.getState()).toMatchObject({ pid: DETACHED_PID, status: 'running' });

        await manager.start(config);

        expect(host.kills).toEqual([]);
        expect(manager.getState()).toMatchObject({ pid: host.launchedPid(), status: 'starting' });
      });

      it('relaunches when its record predates the launch settings, which may differ', async () => {
        leaveDetachedServer({ ...recordedStart(), launchConfig: undefined });
        host.setHealthy(PORT, true);
        const manager = createManager();
        await manager.reconnect();

        await manager.start(config);

        expect(host.kills).toEqual([DETACHED_PID]);
        expect(host.launches).toHaveLength(1);
      });
    });
  });

  describe('a stop that waits for its turn', () => {
    function holdTurn(): () => void {
      const held = createDeferred();
      void turns.run(() => held.promise);

      return () => held.resolve();
    }

    it('logs its failure when it fails after it has answered', async () => {
      const manager = createManager();
      const release = holdTurn();
      vi.spyOn(processRecord, 'read').mockImplementation(() => {
        throw new Error('EACCES: permission denied');
      });

      const stopping = manager.stop(turns);
      await vi.advanceTimersByTimeAsync(5_000);
      await expect(stopping).resolves.toBeUndefined();
      expect(logs.lines).toEqual([]);
      release();
      await vi.advanceTimersByTimeAsync(0);

      expect(logs.lines).toEqual([
        expect.objectContaining({
          err: expect.objectContaining({ message: 'EACCES: permission denied' }),
          level: 'error',
        }),
      ]);
    });

    it('answers when the manager is disposed, and then stops nothing', async () => {
      const manager = createManager();
      await manager.start(config);
      const release = holdTurn();

      const stopping = manager.stop(turns);
      manager.dispose();
      await stopping;
      release();
      await vi.advanceTimersByTimeAsync(0);

      expect(host.terminations).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('settles a wait on the load that holds the turn as running, since that load has not been stopped', async () => {
      const manager = createManager();
      const release = holdTurn();
      host.setHealthy(PORT, true);
      await manager.start(config);
      const settled = manager.waitUntilSettled();

      const stopping = manager.stop(turns);
      expect(manager.getState()).toMatchObject({ pid: host.launchedPid(), status: 'stopping' });
      await vi.advanceTimersByTimeAsync(500);

      await expect(settled).resolves.toMatchObject({ status: 'running' });
      expect(manager.getState()).toMatchObject({ status: 'stopping' });
      release();
      await stopping;
      expect(manager.getState()).toMatchObject({ status: 'idle' });
    });
  });

  it('reconnects to nothing and asks nothing when no PID file was left behind', async () => {
    const manager = createManager();

    await manager.reconnect();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(host.healthChecks).toEqual([]);
    expect(manager.getState()).toMatchObject({ status: 'idle', pid: null });
  });

  it('drops the PID file of a llama-server that is gone, without asking for its health', async () => {
    leaveDetachedServer();
    host.alive.delete(DETACHED_PID);
    const manager = createManager();

    await manager.reconnect();

    expect(host.healthChecks).toEqual([]);
    expect(processRecord.read()).toBeNull();
    expect(manager.getState()).toMatchObject({ status: 'idle', pid: null });
    expect(logs.lines).toEqual([
      expect.objectContaining({ level: 'warn', pid: DETACHED_PID, reason: 'no-such-process' }),
    ]);
  });

  it('stops polling the health of a starting server once disposed, without stopping the server', async () => {
    const manager = createManager();

    await manager.start(config);
    manager.dispose();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(host.healthChecks).toEqual([]);
    expect(host.terminations).toEqual([]);
    expect(host.kills).toEqual([]);
    expect(host.alive.has(host.launchedPid())).toBe(true);
    expect(manager.getState()).toMatchObject({ status: 'starting', pid: host.launchedPid() });
  });

  it('arms no health poll after disposal, even when a reconnect finishes later', async () => {
    leaveDetachedServer();
    const manager = createManager();

    const healthAsked = createDeferred();
    const healthAnswer = createDeferred<boolean>();
    vi.spyOn(host.healthProbe, 'isHealthy').mockImplementation(async (port, timeoutMs) => {
      host.healthChecks.push({ port, timeoutMs });
      healthAsked.resolve();

      return healthAnswer.promise;
    });
    const reconnecting = manager.reconnect();
    await healthAsked.promise;
    manager.dispose();
    healthAnswer.resolve(false);
    await reconnecting;
    await vi.advanceTimersByTimeAsync(5_000);

    expect(host.healthChecks).toEqual([RECONNECT_CHECK]);
  });

  it('stops a llama-server left by a previous API process before starting another, which would otherwise be orphaned', async () => {
    leaveDetachedServer();
    const launchesAtKill: number[] = [];
    vi.spyOn(host.processControl, 'kill').mockImplementation(async (pid) => {
      launchesAtKill.push(host.launches.length);
      host.alive.delete(pid);
    });

    await createManager().start(config);

    expect(launchesAtKill).toEqual([0]);
    expect(host.alive.has(DETACHED_PID)).toBe(false);
    expect(processRecord.read()).toMatchObject({ pid: host.launchedPid() });
  });

  it('reports an adopted llama-server that died as an error and drops its record', async () => {
    leaveDetachedServer();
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
    expect(processRecord.read()).toMatchObject({ pid: host.launchedPid() });
  });

  it('answers what it reports from memory: reading the state probes no process and touches no record', async () => {
    leaveDetachedServer();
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
    expect(manager.getState()).toMatchObject({ pid: host.launchedPid(), status: 'starting' });
  });

  it('stops watching an adopted server once disposed, and leaves its record', async () => {
    leaveDetachedServer();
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

    await manager.stop(turns);
    await manager.start(config);

    expect(host.terminations).toEqual([]);
    expect(host.launches).toHaveLength(1);
  });

  it('stops a llama-server that only the PID file still tracks after an API restart, instead of no-oping', async () => {
    leaveDetachedServer();

    await createManager().stop(turns);

    expect(host.kills).toEqual([DETACHED_PID]);
    expect(host.alive.has(DETACHED_PID)).toBe(false);
  });

  it('reports a llama-server that exits while loading as an error instead of idle', async () => {
    const manager = createManager();

    await manager.start(config);
    host.exit(host.launchedPid(), 1);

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
    host.exit(host.launchedPid(), 1);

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

      expect(host.terminations).toEqual([host.launchedPid()]);
      expect(host.alive.has(host.launchedPid())).toBe(false);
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
      expect(processRecord.read()).toMatchObject({ pid: host.launchedPid() });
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
      host.ignoreTermination(host.launchedPid());
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
      expect(manager.getState()).toMatchObject({
        error: startupTimeoutError,
        pid: host.launchedPid(),
        status: 'error',
      });

      const stopping = manager.stop(turns);
      await vi.advanceTimersByTimeAsync(0);
      expect(host.terminations).toEqual([host.launchedPid()]);
      const settled = manager.waitUntilSettled();
      host.exit(host.launchedPid(), 0);
      await stopping;

      await expect(settled).resolves.toMatchObject({ error: null, status: 'idle' });
      expect(manager.getState()).toMatchObject({ error: null, status: 'idle' });
    });
  });

  describe('a recorded process', () => {
    const OTHER_PROGRAM = 'C:/Windows/explorer.exe';
    const LATER_START_TIME = '2026-12-25T10:30:00.000Z';
    const unverifiableError = `Не удалось проверить, что процесс ${DETACHED_PID} — это llama-server, запущенный раньше. Его модель может занимать память; запуск и остановка повторят проверку. Если она снова не удастся, найдите процесс ${DETACHED_PID} в диспетчере задач и, если это llama-server, завершите его вручную.`;

    function holdIdentityChecks() {
      const { read } = host.identityProbe;
      const asked = createDeferred();
      const released = createDeferred();
      const spy = vi.spyOn(host.identityProbe, 'read').mockImplementation(async (pid, options) => {
        asked.resolve();
        await released.promise;

        return read(pid, options);
      });

      return { asked: asked.promise, release: released.resolve, spy };
    }

    function failNextIdentityCheck(): void {
      vi.spyOn(host.identityProbe, 'read').mockRejectedValueOnce(new Error('powershell exited with code 1'));
    }

    it('drops a record whose pid now runs another program and never signals it', async () => {
      processRecord.leave(detachedRecord());
      host.leaveRunning(DETACHED_PID, OTHER_PROGRAM);
      const manager = createManager();

      await manager.reconnect();
      expect(manager.getState()).toMatchObject({ error: null, model: null, pid: null, status: 'idle' });
      expect(processRecord.read()).toBeNull();
      await vi.advanceTimersByTimeAsync(6 * 60 * 1000);
      await manager.stop(turns);
      await manager.start(config);

      expect(host.kills).toEqual([]);
      expect(host.alive.has(DETACHED_PID)).toBe(true);
      expect(host.healthChecks.filter((check) => check.timeoutMs === RECONNECT_CHECK.timeoutMs)).toEqual([]);
      expect(logs.lines).toEqual([
        expect.objectContaining({ level: 'warn', pid: DETACHED_PID, reason: 'another-executable' }),
      ]);
    });

    it('drops a record whose process started after the recorded start time', async () => {
      processRecord.leave(detachedRecord());
      host.leaveRunning(DETACHED_PID, executablePath(), LATER_START_TIME);

      await createManager().stop(turns);

      expect(host.kills).toEqual([]);
      expect(processRecord.read()).toBeNull();
      expect(logs.lines).toEqual([expect.objectContaining({ level: 'warn', reason: 'another-start-time' })]);
    });

    it('adopts a legacy record whose pid runs our llama-server binary and rewrites it with its identity', async () => {
      leaveDetachedServer(legacyRecord());
      host.setHealthy(PORT, true);
      const manager = createManager();

      await manager.reconnect();

      expect(manager.getState()).toMatchObject({ pid: DETACHED_PID, status: 'running' });
      expect(processRecord.read()).toEqual(detachedRecord());
    });

    it.each([
      ['runs the llama-server of another checkout', 'D:/Другая копия/bin/llama-server', true, 'another-executable'],
      ['cannot be compared, since this checkout has no llama-server', null, false, 'no-llama-server-to-compare'],
    ])('drops a legacy record whose process %s, and logs why', async (_case, runningPath, binaryFound, reason) => {
      processRecord.leave(legacyRecord());
      host.leaveRunning(DETACHED_PID, runningPath ?? executablePath());
      const manager = createManager({ binaryFound });

      await manager.reconnect();

      expect(manager.getState()).toMatchObject({ pid: null, status: 'idle' });
      expect(processRecord.read()).toBeNull();
      expect(host.kills).toEqual([]);
      expect(logs.lines).toEqual([expect.objectContaining({ level: 'warn', pid: DETACHED_PID, reason })]);
    });

    it('logs that no such process runs when it ends while it is checked', async () => {
      leaveDetachedServer();
      vi.spyOn(host.identityProbe, 'read').mockResolvedValue(null);
      const manager = createManager();

      await manager.reconnect();

      expect(manager.getState()).toMatchObject({ status: 'idle' });
      expect(logs.lines).toEqual([expect.objectContaining({ level: 'warn', reason: 'no-such-process' })]);
    });

    it('shows its model as starting while it is checked, with no pid, and settles only after the check', async () => {
      leaveDetachedServer();
      host.setHealthy(PORT, true);
      const check = holdIdentityChecks();
      const manager = createManager();

      const reconnecting = manager.reconnect();
      const settled = manager.waitUntilSettled();
      expect(manager.getState()).toEqual({
        error: null,
        launchConfig: null,
        model: 'model.gguf',
        modelPath: path.join(dataRoot(), 'model.gguf'),
        pid: null,
        port: PORT,
        status: 'starting',
      });
      check.release();
      await reconnecting;

      await expect(settled).resolves.toMatchObject({ pid: DETACHED_PID, status: 'running' });
    });

    it('answers a stop within 5 seconds while the check hangs, says stopping, and stops the server after the check', async () => {
      leaveDetachedServer();
      const check = holdIdentityChecks();
      const manager = createManager();
      const reconnecting = manager.reconnect();
      await check.asked;

      const stopping = manager.stop(turns);
      await vi.advanceTimersByTimeAsync(5_000);
      await stopping;
      expect(manager.getState()).toMatchObject({
        modelPath: detachedRecord().modelPath,
        pid: null,
        status: 'stopping',
      });
      expect(host.kills).toEqual([]);

      const settled = manager.waitUntilSettled();
      check.release();
      await reconnecting;

      await expect(settled).resolves.toMatchObject({ error: null, pid: null, status: 'idle' });
      expect(host.kills).toEqual([DETACHED_PID]);
      expect(host.healthChecks).toEqual([]);
      expect(processRecord.read()).toBeNull();
    });

    it('is checked once for a reconnect, a stop and a start that overlap', async () => {
      leaveDetachedServer();
      const manager = createManager();

      await Promise.all([manager.reconnect(), manager.stop(turns), manager.start(config)]);

      expect(host.identityChecks.filter((pid) => pid === DETACHED_PID)).toEqual([DETACHED_PID]);
      expect(host.kills).toEqual([DETACHED_PID]);
      expect(manager.getState()).toMatchObject({ pid: host.launchedPid(), status: 'starting' });
    });

    it('keeps the record and reports an error when the check itself fails, and checks again on the next stop', async () => {
      leaveDetachedServer();
      failNextIdentityCheck();
      const manager = createManager();

      await manager.reconnect();

      expect(manager.getState()).toMatchObject({
        error: unverifiableError,
        modelPath: detachedRecord().modelPath,
        pid: null,
        status: 'error',
      });
      expect(processRecord.read()).toEqual(detachedRecord());
      expect(host.kills).toEqual([]);
      expect(logs.lines[0]).toMatchObject({
        err: expect.objectContaining({ message: 'powershell exited with code 1' }),
        level: 'warn',
        pid: DETACHED_PID,
      });

      await manager.stop(turns);

      expect(host.kills).toEqual([DETACHED_PID]);
      expect(manager.getState()).toMatchObject({ error: null, pid: null, status: 'idle' });
      expect(processRecord.read()).toBeNull();
    });

    it('launches nothing over a process it could not check, whose record a launch would overwrite', async () => {
      leaveDetachedServer();
      failNextIdentityCheck();
      const manager = createManager();

      await manager.start(config);

      expect(host.launches).toEqual([]);
      expect(host.kills).toEqual([]);
      expect(manager.getState()).toMatchObject({ error: unverifiableError, status: 'error' });
      expect(processRecord.read()).toEqual(detachedRecord());

      await manager.start(config);

      expect(host.kills).toEqual([DETACHED_PID]);
      expect(manager.getState()).toMatchObject({ error: null, pid: host.launchedPid(), status: 'starting' });
    });

    it('returns to idle on a stop once the process it could not check is gone', async () => {
      leaveDetachedServer();
      failNextIdentityCheck();
      const manager = createManager();
      await manager.reconnect();
      host.alive.delete(DETACHED_PID);

      await manager.stop(turns);

      expect(manager.getState()).toMatchObject({ error: null, status: 'idle' });
      expect(processRecord.read()).toBeNull();
      expect(host.kills).toEqual([]);
    });

    it('fails a stop whose record cannot be read, instead of answering that nothing runs', async () => {
      vi.spyOn(processRecord, 'read').mockImplementation(() => {
        throw new Error('EACCES: permission denied');
      });

      await expect(createManager().stop(turns)).rejects.toThrow('EACCES: permission denied');
    });

    it('ends its check and leaves its record when the manager is disposed meanwhile', async () => {
      leaveDetachedServer();
      const aborted: boolean[] = [];
      vi.spyOn(host.identityProbe, 'read').mockImplementation(
        (_pid, { signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              aborted.push(signal.aborted);
              reject(signal.reason);
            });
          }),
      );
      const manager = createManager();
      const starting = manager.start(config);

      manager.dispose();
      await starting;

      expect(aborted).toEqual([true]);
      expect(host.launches).toEqual([]);
      expect(host.kills).toEqual([]);
      expect(processRecord.read()).toEqual(detachedRecord());
      expect(logs.lines).toEqual([]);
    });

    describe('once adopted', () => {
      const endedByItselfError = `Модель не загрузилась за 5 мин: её процесс (${DETACHED_PID}) уже завершился сам. Возможно, не хватает оперативной или видеопамяти.`;

      async function adopt(): Promise<LlmProcessManager> {
        leaveDetachedServer();
        host.setHealthy(PORT, true);
        const manager = createManager();
        await manager.reconnect();
        expect(manager.getState()).toMatchObject({ pid: DETACHED_PID, status: 'running' });

        return manager;
      }

      it('is checked again before the stop and killed once', async () => {
        const manager = await adopt();

        await manager.stop(turns);

        expect(host.identityChecks).toEqual([DETACHED_PID, DETACHED_PID]);
        expect(host.kills).toEqual([DETACHED_PID]);
        expect(manager.getState()).toMatchObject({ status: 'idle' });
      });

      it('is not signalled when another program has taken its pid since', async () => {
        const manager = await adopt();
        host.leaveRunning(DETACHED_PID, OTHER_PROGRAM, LATER_START_TIME);

        await manager.stop(turns);

        expect(host.kills).toEqual([]);
        expect(host.alive.has(DETACHED_PID)).toBe(true);
        expect(manager.getState()).toMatchObject({ error: null, pid: null, status: 'idle' });
        expect(processRecord.read()).toBeNull();
      });

      it('stays tracked and unsignalled when the check before the stop fails, and the next stop ends it', async () => {
        const manager = await adopt();
        failNextIdentityCheck();

        await manager.stop(turns);

        expect(host.kills).toEqual([]);
        expect(manager.getState()).toMatchObject({
          error: `Не удалось остановить llama-server (процесс ${DETACHED_PID})`,
          pid: DETACHED_PID,
          status: 'error',
        });
        expect(processRecord.read()).toEqual(detachedRecord());

        await manager.stop(turns);

        expect(host.kills).toEqual([DETACHED_PID]);
        expect(manager.getState()).toMatchObject({ error: null, status: 'idle' });
      });

      it('is not signalled by the startup timeout when another program has taken its pid since', async () => {
        leaveDetachedServer();
        const manager = createManager();
        await manager.reconnect();
        host.leaveRunning(DETACHED_PID, OTHER_PROGRAM, LATER_START_TIME);

        await vi.advanceTimersByTimeAsync(5 * 60 * 1000);

        expect(host.kills).toEqual([]);
        expect(manager.getState()).toMatchObject({ error: endedByItselfError, pid: null, status: 'error' });
        expect(processRecord.read()).toBeNull();
      });

      it('is not said to have been stopped by the startup timeout when it ends while it is checked for the kill', async () => {
        leaveDetachedServer();
        const manager = createManager();
        await manager.reconnect();
        await vi.advanceTimersByTimeAsync(5 * 60 * 1000 - 1);
        const check = holdIdentityChecks();
        await vi.advanceTimersByTimeAsync(1);
        await check.asked;

        host.alive.delete(DETACHED_PID);
        await vi.advanceTimersByTimeAsync(2_000);
        check.release();
        await vi.advanceTimersByTimeAsync(0);

        expect(host.kills).toEqual([]);
        expect(manager.getState()).toMatchObject({ error: endedByItselfError, pid: null, status: 'error' });
      });

      it('is said to have been stopped by the startup timeout when its kill ends it before the kill command returns', async () => {
        leaveDetachedServer();
        const manager = createManager();
        await manager.reconnect();
        vi.spyOn(host.processControl, 'kill').mockImplementation((pid) => {
          host.alive.delete(pid);

          return new Promise(() => undefined);
        });

        await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 2_000);

        expect(manager.getState()).toMatchObject({
          error: expect.stringContaining('и была остановлена'),
          pid: null,
          status: 'error',
        });
      });
    });
  });

  describe('the record of a launch', () => {
    it('is written in the same step as the spawn, before the start time is known, which the start does not wait for', async () => {
      const startTime = createDeferred<string>();
      vi.spyOn(host.identityProbe, 'read').mockImplementation(async () => ({
        image: { kind: 'executable-path', path: executablePath() },
        startTime: await startTime.promise,
      }));
      const manager = createManager();

      await manager.start(config);
      const atLaunch = processRecord.read();
      startTime.resolve(FAKE_PROCESS_START_TIME);
      await vi.advanceTimersByTimeAsync(0);

      expect(atLaunch).toMatchObject({
        executablePath: executablePath(),
        pid: host.launchedPid(),
        processStartTime: null,
      });
      expect(processRecord.read()).toEqual({ ...atLaunch, processStartTime: FAKE_PROCESS_START_TIME });
    });

    it('is not written back once the server has exited while its start time was read', async () => {
      const startTime = createDeferred<string>();
      vi.spyOn(host.identityProbe, 'read').mockImplementation(async () => ({
        image: { kind: 'executable-path', path: executablePath() },
        startTime: await startTime.promise,
      }));
      await createManager().start(config);

      host.exit(host.launchedPid(), 1);
      startTime.resolve(FAKE_PROCESS_START_TIME);
      await vi.advanceTimersByTimeAsync(0);

      expect(processRecord.read()).toBeNull();
    });

    it('stays without a start time when that cannot be read, and the next API process adopts the server by its executable', async () => {
      vi.spyOn(host.identityProbe, 'read').mockRejectedValueOnce(new Error('powershell exited with code 1'));
      const manager = createManager();
      await manager.start(config);
      await vi.advanceTimersByTimeAsync(0);
      expect(processRecord.read()).toMatchObject({ pid: host.launchedPid(), processStartTime: null });
      expect(logs.lines).toEqual([expect.objectContaining({ level: 'warn', pid: host.launchedPid() })]);
      manager.dispose();
      host.setHealthy(PORT, true);

      const nextManager = createManager();
      await nextManager.reconnect();

      expect(nextManager.getState()).toMatchObject({ pid: host.launchedPid(), status: 'running' });
      expect(processRecord.read()).toMatchObject({ processStartTime: FAKE_PROCESS_START_TIME });
    });

    it('ends the new llama-server when it cannot be written, since no later API process could find that server', async () => {
      processRecord.failNextWrite('EACCES: permission denied');
      const manager = createManager();

      await manager.start(config);
      await vi.advanceTimersByTimeAsync(0);

      expect(host.terminations).toEqual([host.launchedPid()]);
      expect(host.alive.has(host.launchedPid())).toBe(false);
      expect(host.identityChecks).toEqual([]);
      expect(manager.getState()).toMatchObject({
        error:
          'Запущенный llama-server остановлен: не удалось сохранить запись о его процессе (EACCES: permission denied)',
        modelPath: config.modelPath,
        pid: null,
        status: 'error',
      });
    });

    it('ends the new llama-server also when the manager is disposed before the write fails', async () => {
      const manager = createManager();
      vi.spyOn(processRecord, 'write').mockImplementation(async () => {
        manager.dispose();
        throw new Error('ENOSPC: no space left on device');
      });

      await manager.start(config);

      expect(host.terminations).toEqual([host.launchedPid()]);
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
    host.exit(host.launchedPid(), 1);
    await manager.start(config);

    expect(manager.getState()).toMatchObject({ status: 'starting', error: null });
  });

  it('never signals the PID of a crashed llama-server when the next model starts, since the OS may have reused it', async () => {
    const manager = createManager();

    await manager.start(config);
    const crashedPid = host.launchedPid();
    host.exit(crashedPid, 1);
    host.alive.add(crashedPid);
    await manager.start(config);

    expect(host.kills).toEqual([]);
    expect(host.terminations).toEqual([]);
    expect(host.forcedKills).toEqual([]);
    expect(manager.getState()).toMatchObject({ status: 'starting', pid: host.launchedPid(1) });
  });

  it('start, stop, start never signals the first PID again, since the OS may have reused it', async () => {
    const manager = createManager();

    await manager.start(config);
    const firstPid = host.launchedPid();
    await manager.stop(turns);
    host.alive.add(firstPid);
    await manager.start(config);

    expect(host.terminations).toEqual([firstPid]);
    expect(host.forcedKills).toEqual([]);
    expect(host.kills).toEqual([]);
  });

  it('goes on giving the log of a server that crashed, which tells why', async () => {
    const manager = createManager();
    await manager.start(config);
    await leaveLog('не удалось выделить буфер CUDA\n');

    host.exit(host.launchedPid(), 1);

    expect(manager.getState().status).toBe('error');
    await expect(manager.getLogs()).resolves.toEqual(['не удалось выделить буфер CUDA']);
  });

  it('returns to idle without the previous crash after stop', async () => {
    const manager = createManager();

    await manager.start(config);
    host.exit(host.launchedPid(), 1);
    await manager.stop(turns);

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
      pid: host.launchedPid(),
      launchConfig: expected,
    });
  });

  it('reports unknown launch parameters for a llama-server whose PID file predates them, instead of guessing', async () => {
    leaveDetachedServer();
    host.setHealthy(PORT, true);
    const manager = createManager();

    await manager.reconnect();

    expect(manager.getState()).toMatchObject({ status: 'running', launchConfig: null });
    expect(logs.lines).toEqual([]);
  });

  it('logs a malformed launchConfig in the PID file once and reports it as unknown, since the record is the server fault', async () => {
    leaveDetachedServer({ ...detachedRecord(), launchConfig: { contextSize: 'восемь тысяч' } });
    host.setHealthy(PORT, true);
    const manager = createManager();

    await manager.reconnect();

    expect(manager.getState()).toMatchObject({ status: 'running', launchConfig: null });
    expect(manager.getState().launchConfig).toBeNull();
    expect(logs.lines).toEqual([expect.objectContaining({ level: 'warn', pid: DETACHED_PID })]);
  });
});
