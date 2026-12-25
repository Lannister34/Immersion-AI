import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { FakeRuntimeProcess } from '../../../test-support/fake-runtime-process.js';
import type { ModelScanner, RuntimeModelScanResult, ScannedModelSummary } from './model-scanner.js';
import { reconnectDetachedRuntime } from './reconnect-detached-runtime.js';

const MODELS_DIR = path.resolve('Модели');
const MODEL_PATH = path.join(MODELS_DIR, 'Автор', 'Квен-14B.gguf');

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
  const runtimeProcess = new FakeRuntimeProcess({ defaultModelsDir: MODELS_DIR });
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

  return { lines, logger, modelScanner: { scan }, runtimeConfig: { read }, runtimeProcess };
}

describe('reconnectDetachedRuntime', () => {
  it('logs the runtime state it found, idle when no previous API process left a llama-server behind, without scanning', async () => {
    const { lines, ...dependencies } = arrange();

    await reconnectDetachedRuntime(dependencies);

    expect(dependencies.runtimeProcess.reconnects).toBe(1);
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
    const { lines, ...dependencies } = arrange([
      listedModel('Квен-14B.gguf', path.join(MODELS_DIR, 'Квен-14B.gguf')),
      listedModel('Автор/Квен-14B.gguf', MODEL_PATH),
    ]);
    dependencies.runtimeProcess.runAs({ modelPath: MODEL_PATH });

    await reconnectDetachedRuntime(dependencies);

    expect(dependencies.runtimeProcess.getState().model).toBe('Автор/Квен-14B.gguf');
    expect(lines).toEqual([expect.objectContaining({ level: 'info', model: 'Автор/Квен-14B.gguf' })]);
  });

  it('keeps the recorded name of an adopted model the list does not hold, as while its folder is unavailable', async () => {
    const { lines: _lines, ...dependencies } = arrange();
    dependencies.runtimeProcess.runAs({ modelName: 'Автор/Квен-14B.gguf', modelPath: MODEL_PATH });

    await reconnectDetachedRuntime(dependencies);

    expect(dependencies.runtimeProcess.getState().model).toBe('Автор/Квен-14B.gguf');
  });

  it('adopts the llama-server under its recorded name when the stored config cannot be read, and logs why', async () => {
    const { lines, ...dependencies } = arrange();
    dependencies.runtimeProcess.runAs({ modelName: 'Автор/Квен-14B.gguf', modelPath: MODEL_PATH });
    dependencies.runtimeConfig.read.mockImplementation(() => {
      throw new Error('EIO: i/o error, read');
    });

    await reconnectDetachedRuntime(dependencies);

    expect(dependencies.runtimeProcess.reconnects).toBe(1);
    expect(dependencies.runtimeProcess.getState()).toMatchObject({ model: 'Автор/Квен-14B.gguf', status: 'running' });
    expect(lines).toEqual([
      expect.objectContaining({ err: expect.objectContaining({ message: 'EIO: i/o error, read' }), level: 'warn' }),
      expect.objectContaining({ level: 'info', msg: 'llm-process: reconnect finished' }),
    ]);
  });

  it('logs a failed reconnect and resolves, so the API keeps serving', async () => {
    const { lines, ...dependencies } = arrange();
    vi.spyOn(dependencies.runtimeProcess, 'reconnect').mockRejectedValueOnce(
      new Error('EACCES: permission denied, open .llm-server.json'),
    );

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
