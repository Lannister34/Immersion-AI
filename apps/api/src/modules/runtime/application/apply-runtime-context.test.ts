import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { FakeLlamaServerHost } from '../../../test-support/fake-llama-server-host.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { createRuntimeLogFile } from '../infrastructure/runtime-log-file.js';
import { createRuntimeProcessRecordFile } from '../infrastructure/runtime-process-record-file.js';
import { type ApplyRuntimeContextDependencies, applyRuntimeContext } from './apply-runtime-context.js';
import { LlmProcessManager } from './llm-process-manager.js';

const PORT = 59_999;
const LAUNCH = { contextSize: 32_256, flashAttention: true, gpuLayers: 40, threads: 6 };

describe('applyRuntimeContext over a server that will not stop', () => {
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
      logFile: createRuntimeLogFile({ filePath: path.join(dataRoot(), 'logs', 'llm-server.log'), logger }),
      logger,
      processRecord: createRuntimeProcessRecordFile({ filePath: path.join(dataRoot(), '.llm-server.json'), logger }),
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
        rollbackFailure: 'Не удалось остановить llama-server (процесс 900001)',
      },
    });
    await vi.advanceTimersByTimeAsync(16_000);
    await applying;

    expect(host.launches).toHaveLength(1);
    expect(runtimeProcess.getState()).toMatchObject({ pid: 900_001, status: 'error' });
  });

  it('brings the previous context back when the server gives in to the second stop', async () => {
    const applying = expect(applyRuntimeContext({ contextSize: 48_000 }, dependencies)).rejects.toMatchObject({
      failure: { rollbackFailure: null },
    });
    await vi.advanceTimersByTimeAsync(7_000);
    host.allowKills(900_001);
    await vi.advanceTimersByTimeAsync(1_500);
    await applying;

    expect(host.launches).toHaveLength(2);
    expect(runtimeProcess.getState()).toMatchObject({ launchConfig: LAUNCH, pid: 900_002, status: 'running' });
  });
});
