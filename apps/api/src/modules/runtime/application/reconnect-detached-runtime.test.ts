import path from 'node:path';

import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { createSerialQueue } from '../../../platform/concurrency/serial-queue.js';
import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createDeferred } from '../../../test-support/deferred.js';
import { FAKE_PROCESS_START_TIME, FakeLlamaServerHost } from '../../../test-support/fake-llama-server-host.js';
import { InMemoryProcessRecord } from '../../../test-support/in-memory-process-record.js';
import { PID_NO_SYSTEM_ASSIGNS } from '../../../test-support/pid-no-system-assigns.js';
import { LlmProcessManager } from './llm-process-manager.js';
import type { ModelScanner, RuntimeModelScanResult, ScannedModelSummary } from './model-scanner.js';
import { reconnectDetachedRuntime } from './reconnect-detached-runtime.js';

const MODELS_DIR = path.resolve('Модели');
const MODEL_PATH = path.join(MODELS_DIR, 'Автор', 'Квен-14B.gguf');
const EXECUTABLE_PATH = path.resolve('bin', 'llama-server');
const PORT = 6006;

function listedModel(name: string, modelPath: string): ScannedModelSummary {
  return {
    name,
    path: modelPath,
    reachablePaths: [modelPath],
    size: 4,
    sourceDirectory: MODELS_DIR,
    visionProjectorPath: null,
  };
}

function arrange(models: ScannedModelSummary[] = []) {
  const { logger, lines } = createCapturingLogger();
  const host = new FakeLlamaServerHost();
  const processRecord = new InMemoryProcessRecord();
  const runtimeProcess = new LlmProcessManager({
    binaryLocator: { locate: () => null },
    host,
    logFile: { close: () => undefined, open: () => undefined, readTail: () => [], write: () => undefined },
    logger,
    platform: 'linux',
    processRecord,
    projectRoot: path.dirname(MODELS_DIR),
  });
  onTestFinished(() => runtimeProcess.dispose());
  const reconnect = vi.spyOn(runtimeProcess, 'reconnect');
  const scan = vi
    .fn<ModelScanner['scan']>()
    .mockResolvedValue({ directories: [{ path: MODELS_DIR, exists: true }], models } satisfies RuntimeModelScanResult);
  const read = vi.fn(() => ({
    contextSize: 8192,
    flashAttention: false,
    gpuLayers: 0,
    modelsDirs: [MODELS_DIR],
    port: 5001,
    threads: 0,
  }));

  function leaveDetachedServer(model: string): void {
    processRecord.leave({
      executablePath: EXECUTABLE_PATH,
      mmprojPath: null,
      model,
      modelPath: MODEL_PATH,
      pid: PID_NO_SYSTEM_ASSIGNS,
      port: PORT,
      processStartTime: FAKE_PROCESS_START_TIME,
    });
    host.leaveRunning(PID_NO_SYSTEM_ASSIGNS, EXECUTABLE_PATH);
    host.setHealthy(PORT, true);
  }

  return {
    dependencies: {
      lifecycle: createSerialQueue(),
      logger,
      modelScanner: { scan },
      runtimeConfig: { read },
      runtimeProcess,
    },
    leaveDetachedServer,
    lines,
    reconnect,
  };
}

describe('reconnectDetachedRuntime', () => {
  it('logs the runtime state it found, idle when no previous API process left a llama-server behind, without scanning', async () => {
    const { dependencies, lines, reconnect } = arrange();

    await reconnectDetachedRuntime(dependencies);

    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(dependencies.modelScanner.scan).not.toHaveBeenCalled();
    expect(lines).toEqual([
      expect.objectContaining({
        level: 'info',
        model: null,
        msg: 'llm-process: reconnect finished',
        pid: null,
        status: 'idle',
      }),
    ]);
  });

  it('names an adopted model as the model list does, though its record holds the bare file name', async () => {
    const { dependencies, leaveDetachedServer, lines } = arrange([
      listedModel('Квен-14B.gguf', path.join(MODELS_DIR, 'Квен-14B.gguf')),
      listedModel('Автор/Квен-14B.gguf', MODEL_PATH),
    ]);
    leaveDetachedServer('Квен-14B.gguf');

    await reconnectDetachedRuntime(dependencies);

    expect(dependencies.runtimeProcess.getState().model).toBe('Автор/Квен-14B.gguf');
    expect(lines).toEqual([expect.objectContaining({ level: 'info', model: 'Автор/Квен-14B.gguf' })]);
  });

  it('keeps the recorded name of an adopted model the list does not hold, as while its folder is unavailable', async () => {
    const { dependencies, leaveDetachedServer } = arrange();
    leaveDetachedServer('Автор/Квен-14B.gguf');

    await reconnectDetachedRuntime(dependencies);

    expect(dependencies.runtimeProcess.getState().model).toBe('Автор/Квен-14B.gguf');
  });

  it('lets the next lifecycle command run while the lookup of the name still scans a slow folder', async () => {
    const { dependencies, leaveDetachedServer, lines } = arrange();
    leaveDetachedServer('Квен-14B.gguf');
    const scanning = createDeferred<RuntimeModelScanResult>();
    dependencies.modelScanner.scan.mockReturnValueOnce(scanning.promise);

    const reconnecting = reconnectDetachedRuntime(dependencies);
    const statusOfNextCommand = await dependencies.lifecycle.run(
      async () => dependencies.runtimeProcess.getState().status,
    );

    expect(statusOfNextCommand).toBe('running');
    expect(lines).toEqual([]);
    scanning.resolve({ directories: [], models: [listedModel('Автор/Квен-14B.gguf', MODEL_PATH)] });
    await reconnecting;
    expect(dependencies.runtimeProcess.getState().model).toBe('Автор/Квен-14B.gguf');
  });

  it('adopts the llama-server under its recorded name when the stored config cannot be read, and logs why', async () => {
    const { dependencies, leaveDetachedServer, lines, reconnect } = arrange();
    leaveDetachedServer('Автор/Квен-14B.gguf');
    dependencies.runtimeConfig.read.mockImplementation(() => {
      throw new Error('EIO: i/o error, read');
    });

    await reconnectDetachedRuntime(dependencies);

    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(dependencies.runtimeProcess.getState()).toMatchObject({ model: 'Автор/Квен-14B.gguf', status: 'running' });
    expect(lines).toEqual([
      expect.objectContaining({ err: expect.objectContaining({ message: 'EIO: i/o error, read' }), level: 'warn' }),
      expect.objectContaining({ level: 'info', msg: 'llm-process: reconnect finished' }),
    ]);
  });

  it('logs a failed reconnect and resolves, so the API keeps serving', async () => {
    const { dependencies, lines, reconnect } = arrange();
    reconnect.mockRejectedValueOnce(new Error('EACCES: permission denied, open .llm-server.json'));

    await expect(reconnectDetachedRuntime(dependencies)).resolves.toBeUndefined();
    expect(lines).toEqual([
      expect.objectContaining({
        err: expect.objectContaining({ message: 'EACCES: permission denied, open .llm-server.json' }),
        level: 'error',
        msg: 'llm-process: reconnect error',
      }),
    ]);
  });
});
