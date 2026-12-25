import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { createSerialQueue } from '../../../platform/concurrency/serial-queue.js';
import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { FakeLlamaServerHost } from '../../../test-support/fake-llama-server-host.js';
import { InMemoryProcessRecord } from '../../../test-support/in-memory-process-record.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { type ApplyRuntimeContextDependencies, applyRuntimeContext } from './apply-runtime-context.js';
import { LlmProcessManager } from './llm-process-manager.js';

const PORT = 59_999;
const LAUNCH = { contextSize: 32_256, flashAttention: true, gpuLayers: 40, threads: 6 };

describe('applyRuntimeContext when the new context does not take', () => {
  const dataRoot = useTemporaryDataRoot();
  let host: FakeLlamaServerHost;
  let runtimeProcess: LlmProcessManager;
  let dependencies: ApplyRuntimeContextDependencies;

  beforeEach(async () => {
    vi.useFakeTimers();
    host = new FakeLlamaServerHost();
    const { logger } = createCapturingLogger();
    const modelPath = path.join(dataRoot(), 'Модель.gguf');
    runtimeProcess = new LlmProcessManager({
      binaryLocator: { locate: () => ({ executablePath: 'llama-server', runtimeRoot: dataRoot() }) },
      host,
      logger,
      logTail: { readTail: async () => [] },
      platform: 'linux',
      processRecord: new InMemoryProcessRecord(),
      projectRoot: dataRoot(),
    });
    onTestFinished(() => runtimeProcess.dispose());
    dependencies = {
      generationActivity: { hasActiveGeneration: () => false },
      modelScanner: { scan: async () => ({ directories: [], models: [] }) },
      runtimeConfig: { read: () => ({ ...LAUNCH, modelsDirs: [], port: PORT }) },
      runtimeProcess,
    };
    host.setHealthy(PORT, true);
    await runtimeProcess.start({ ...LAUNCH, modelName: 'Модель.gguf', modelPath, port: PORT });
    await vi.advanceTimersByTimeAsync(500);
    host.surviveKills(900_001);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fails the apply with the failed stop as its reason, instead of answering that all is well', async () => {
    const applying = expect(applyRuntimeContext({ contextSize: 48_000 }, dependencies)).rejects.toMatchObject({
      failure: {
        previousContextSize: 32_256,
        reason: 'Не удалось остановить llama-server (процесс 900001)',
        requestedContextSize: 48_000,
        rollback: { reason: 'Не удалось остановить llama-server (процесс 900001)', stage: 'stop' },
        stage: 'stop',
      },
    });
    await vi.advanceTimersByTimeAsync(16_000);
    await applying;

    expect(host.launches).toHaveLength(1);
    expect(runtimeProcess.getState()).toMatchObject({ pid: 900_001, status: 'error' });
  });

  it('brings the previous context back when the server gives in to the second stop', async () => {
    const applying = expect(applyRuntimeContext({ contextSize: 48_000 }, dependencies)).rejects.toMatchObject({
      failure: { rollback: null, stage: 'stop' },
    });
    await vi.advanceTimersByTimeAsync(7_000);
    host.allowKills(900_001);
    await vi.advanceTimersByTimeAsync(1_500);
    await applying;

    expect(host.launches).toHaveLength(2);
    expect(runtimeProcess.getState()).toMatchObject({ launchConfig: LAUNCH, pid: 900_002, status: 'running' });
  });

  it('blames the launch when the new model crashes while loading, and says the old context is back', async () => {
    host.allowKills(900_001);
    const applying = expect(applyRuntimeContext({ contextSize: 48_000 }, dependencies)).rejects.toMatchObject({
      failure: { reason: 'llama-server завершился с кодом 1', rollback: null, stage: 'launch' },
    });
    await vi.advanceTimersByTimeAsync(0);
    host.exit(900_002, 1);
    await vi.advanceTimersByTimeAsync(1_000);
    await applying;

    expect(runtimeProcess.getState()).toMatchObject({ launchConfig: LAUNCH, status: 'running' });
  });

  it('blames the launch when the new model never answers, though its process then survives the kill', async () => {
    host.allowKills(900_001);
    host.surviveKills(900_002);
    host.setHealthy(PORT, false);
    const applying = expect(applyRuntimeContext({ contextSize: 48_000 }, dependencies)).rejects.toMatchObject({
      failure: {
        reason: expect.stringContaining('Модель не загрузилась за 5 мин'),
        rollback: { reason: 'Не удалось остановить llama-server (процесс 900002)', stage: 'stop' },
        stage: 'launch',
      },
    });
    await vi.advanceTimersByTimeAsync(330_000);
    await applying;

    expect(host.launches).toHaveLength(2);
  });

  describe('while a stop waits behind it', () => {
    function applyInItsTurn() {
      const turns = createSerialQueue();
      const applying = turns.run(() => applyRuntimeContext({ contextSize: 48_000 }, dependencies));

      return { applying, turns };
    }

    it('leaves the previous context unloaded once the new launch fails, and the stop unloads the rest', async () => {
      host.allowKills(900_001);
      const { applying, turns } = applyInItsTurn();
      const refused = expect(applying).rejects.toMatchObject({
        failure: { reason: 'llama-server завершился с кодом 1', rollback: 'left-to-awaited-stop', stage: 'launch' },
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(host.launchedPid(1)).toBe(900_002);
      const stopping = runtimeProcess.stop(turns);

      host.exit(900_002, 1);
      await vi.advanceTimersByTimeAsync(0);
      await refused;
      await stopping;

      expect(host.launches).toHaveLength(2);
      expect(runtimeProcess.getState()).toMatchObject({ error: null, pid: null, status: 'idle' });
    });

    it('leaves a server that would not end to that stop, instead of loading its context again', async () => {
      const { applying, turns } = applyInItsTurn();
      const refused = expect(applying).rejects.toMatchObject({
        failure: { rollback: 'left-to-awaited-stop', stage: 'stop' },
      });
      await vi.advanceTimersByTimeAsync(1_000);
      const stopping = runtimeProcess.stop(turns);

      await vi.advanceTimersByTimeAsync(7_000);
      await refused;
      host.allowKills(900_001);
      await vi.advanceTimersByTimeAsync(5_000);
      await stopping;

      expect(host.launches).toHaveLength(1);
      expect(runtimeProcess.getState()).toMatchObject({ error: null, pid: null, status: 'idle' });
    });
  });
});
