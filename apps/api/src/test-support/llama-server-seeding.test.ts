import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createSerialQueue } from '../platform/concurrency/serial-queue.js';
import { seedRunningLlamaServer } from './llama-server-seeding.js';
import { createTestApi } from './test-api.js';

const LAUNCH = { contextSize: 32_256, flashAttention: true, gpuLayers: 40, threads: 6 };

describe('seedRunningLlamaServer', () => {
  it('has the real manager adopt a recorded server, with its launch and projector, and starts no process', async () => {
    const api = await createTestApi({ llamaServerBinary: true });
    const modelPath = path.join(api.dataRoot, 'Модели', 'Квен-VL.gguf');
    const mmprojPath = path.join(api.dataRoot, 'Модели', 'mmproj-Квен-VL.gguf');

    const pid = await seedRunningLlamaServer(api, { launchConfig: LAUNCH, mmprojPath, modelPath, port: 6011 });

    expect(api.dependencies.runtimeProcess.getState()).toEqual({
      error: null,
      launchConfig: LAUNCH,
      model: 'Квен-VL.gguf',
      modelPath,
      pid,
      port: 6011,
      status: 'running',
    });
    expect(api.dependencies.runtimeProcess.getVisionProjectorPath()).toBe(mmprojPath);
    expect(api.llamaServer.identityChecks).toEqual([pid]);
    expect(api.llamaServer.launches).toEqual([]);
  });

  it('refuses an api without a llama-server binary', async () => {
    const api = await createTestApi();

    await expect(seedRunningLlamaServer(api, { modelPath: 'Квен.gguf' })).rejects.toThrow('llamaServerBinary: true');
  });

  it('refuses a second seed while the first server runs, and leaves the first and its record as they were', async () => {
    const api = await createTestApi({ llamaServerBinary: true });
    const recordPath = path.join(api.dataRoot, '.llm-server.json');
    await seedRunningLlamaServer(api, { modelPath: 'Квен.gguf', port: 6011 });
    const recordOfTheFirst = await readFile(recordPath, 'utf8');

    await expect(seedRunningLlamaServer(api, { modelPath: 'Гемма.gguf', port: 6012 })).rejects.toThrow(
      'already reports running',
    );

    expect(api.dependencies.runtimeProcess.getState()).toMatchObject({ modelPath: 'Квен.gguf', port: 6011 });
    await expect(readFile(recordPath, 'utf8')).resolves.toBe(recordOfTheFirst);
  });

  it('refuses a seed after a stop, whose removed record the app never reads again', async () => {
    const api = await createTestApi({ llamaServerBinary: true });
    await seedRunningLlamaServer(api, { modelPath: 'Квен.gguf' });
    await api.dependencies.runtimeProcess.stop(createSerialQueue());

    await expect(seedRunningLlamaServer(api, { modelPath: 'Квен.gguf' })).rejects.toThrow('it reports idle');
  });
});
