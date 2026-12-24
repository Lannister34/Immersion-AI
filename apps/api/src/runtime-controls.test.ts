import fs from 'node:fs/promises';
import path from 'node:path';

import {
  type RuntimeConfigCommand,
  RuntimeLogsResponseSchema,
  RuntimeOverviewResponseSchema,
} from '@immersion/contracts/runtime';
import { describe, expect, it, vi } from 'vitest';

import { createNativeDirectoryPicker, type DirectoryPicker } from './modules/runtime/index.js';
import type { CommandRunner } from './platform/process/command-runner.js';
import { createTestApi } from './test-support/test-api.js';
import { useTestApi } from './test-support/use-test-api.js';

const RUNTIME_CONFIG = { port: 5001, gpuLayers: 0, contextSize: 8192, flashAttention: false, threads: 0 };

function spelledWithForwardSlashes(filePath: string): string {
  return filePath.split(path.sep).join('/');
}

describe('runtime control routes', () => {
  const api = useTestApi();

  function runBuiltinServer(modelPath: string) {
    api().fakeRuntime().runAs({ modelPath, port: 5001 });
  }

  async function scanModelsIn(modelsDir: string) {
    const response = await api().app.inject({
      method: 'PUT',
      url: '/api/runtime/config',
      payload: { ...RUNTIME_CONFIG, modelsDirs: [modelsDir] },
    });

    expect(response.statusCode).toBe(200);

    return RuntimeOverviewResponseSchema.parse(response.json());
  }

  async function readActiveModels() {
    const response = await api().app.inject({ method: 'GET', url: '/api/runtime/overview' });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(overview.serverStatus.status).toBe('running');

    return Object.fromEntries(overview.models.map((model) => [model.name, model.isActive]));
  }

  async function writeTwoModelsSharingAFileName() {
    const modelsDir = path.join(api().dataRoot, 'Модели');
    await fs.mkdir(path.join(modelsDir, 'qwen'), { recursive: true });
    await fs.writeFile(path.join(modelsDir, 'qwen', 'Квен-14B.Q4_K_M.gguf'), 'gguf');
    await fs.writeFile(path.join(modelsDir, 'Квен-14B.Q4_K_M.gguf'), 'gguf');

    return modelsDir;
  }

  it('returns empty runtime logs while no server output was captured', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/runtime/logs',
    });
    const logs = RuntimeLogsResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(logs.lines).toEqual([]);
    expect(logs.status).toBe('idle');
  });

  it('updates runtime config without overwriting unrelated user settings, and accepts but never stores a contextSize, which now comes from the preset', async () => {
    const { app, settings } = api();
    await settings.write({
      userName: 'Misha',
      llmServerConfig: {
        modelsDirs: ['old-models'],
        port: 5001,
        gpuLayers: 0,
        contextSize: 8192,
        flashAttention: false,
        threads: 0,
      },
    });
    const command: RuntimeConfigCommand = {
      modelsDirs: ['models'],
      port: 5010,
      gpuLayers: 42,
      contextSize: 16384,
      flashAttention: true,
      threads: 8,
    };

    const response = await app.inject({
      method: 'PUT',
      url: '/api/runtime/config',
      payload: command,
    });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());
    const stored = await settings.read();

    expect(response.statusCode).toBe(200);
    expect(overview.serverConfig).toMatchObject({
      port: 5010,
      gpuLayers: 42,
      contextSize: 8192,
      flashAttention: true,
      threads: 8,
    });
    expect(stored.userName).toBe('Misha');
    expect(stored.llmServerConfig).toMatchObject({ ...command, contextSize: 8192 });
  });

  it('merges a partial runtime config into the stored one, so the launch and directory forms never undo each other', async () => {
    const { app, settings } = api();
    const stored = {
      modelsDirs: ['old-models'],
      port: 5001,
      gpuLayers: 99,
      contextSize: 8192,
      flashAttention: true,
      threads: 8,
    };
    await settings.write({ userName: 'Misha', llmServerConfig: stored });

    const launchSave = await app.inject({
      method: 'PUT',
      url: '/api/runtime/config',
      payload: { contextSize: 32_256, gpuLayers: 40, flashAttention: false, threads: 0 },
    });
    const directorySave = await app.inject({
      method: 'PUT',
      url: '/api/runtime/config',
      payload: { modelsDirs: ['Модели', 'Модели'] },
    });

    expect(launchSave.statusCode).toBe(200);
    expect(directorySave.statusCode).toBe(200);
    expect((await settings.read()).llmServerConfig).toEqual({
      modelsDirs: ['Модели'],
      port: 5001,
      gpuLayers: 40,
      contextSize: 8192,
      flashAttention: false,
      threads: 0,
    });
  });

  it('dedupes updated modelsDirs, scans their models, and marks missing directories without failing the overview', async () => {
    const { app, dataRoot } = api();
    const modelsDir = path.join(dataRoot, 'gguf-models');
    const missingDir = path.join(dataRoot, 'no-such-dir');
    await fs.mkdir(modelsDir, { recursive: true });
    await fs.writeFile(path.join(modelsDir, 'dummy.gguf'), 'stub');

    const response = await app.inject({
      method: 'PUT',
      url: '/api/runtime/config',
      payload: {
        modelsDirs: [modelsDir, missingDir, modelsDir],
        port: 5001,
        gpuLayers: 0,
        contextSize: 8192,
        flashAttention: false,
        threads: 0,
      },
    });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(overview.serverConfig.modelsDirs).toEqual([modelsDir, missingDir]);
    expect(overview.models.map((model) => model.name)).toEqual(['dummy.gguf']);
    expect(overview.modelsDirsStatus).toEqual([
      { path: modelsDir, exists: true },
      { path: missingDir, exists: false },
    ]);
  });

  it('reports each scanned model with its own mmproj projector and hides projectors from the list', async () => {
    const { app, dataRoot } = api();
    const modelsDir = path.join(dataRoot, 'models-root');
    const visionDir = path.join(modelsDir, 'vl');
    const textDir = path.join(modelsDir, 'text');
    await fs.mkdir(visionDir, { recursive: true });
    await fs.mkdir(textDir, { recursive: true });
    const projectorPath = path.join(visionDir, 'mmproj-F16.gguf');
    const flatProjectorPath = path.join(modelsDir, 'mmproj-Gemma-3-4B-f16.gguf');
    await fs.writeFile(path.join(visionDir, 'Qwen-VL-Q4_K_M.gguf'), 'gguf');
    await fs.writeFile(path.join(visionDir, 'Qwen-VL-Q8_0.gguf'), 'gguf');
    await fs.writeFile(projectorPath, 'gguf');
    await fs.writeFile(path.join(textDir, 'Qwen-VL-Q2_K.gguf'), 'gguf');
    await fs.writeFile(path.join(modelsDir, 'Gemma-3-4B-Q4_K_M.gguf'), 'gguf');
    await fs.writeFile(path.join(modelsDir, 'Llama-3-8B-Q4_K_M.gguf'), 'gguf');
    await fs.writeFile(flatProjectorPath, 'gguf');

    const response = await app.inject({
      method: 'PUT',
      url: '/api/runtime/config',
      payload: {
        modelsDirs: [modelsDir],
        port: 5001,
        gpuLayers: 0,
        contextSize: 8192,
        flashAttention: false,
        threads: 0,
      },
    });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(Object.fromEntries(overview.models.map((model) => [model.name, model.visionProjectorPath]))).toEqual({
      'Gemma-3-4B-Q4_K_M.gguf': flatProjectorPath,
      'Llama-3-8B-Q4_K_M.gguf': null,
      'text/Qwen-VL-Q2_K.gguf': null,
      'vl/Qwen-VL-Q4_K_M.gguf': projectorPath,
      'vl/Qwen-VL-Q8_0.gguf': projectorPath,
    });
  });

  it('marks the listed model the runtime runs as active, though its start path used forward slashes and ".."', async () => {
    const modelsDir = await writeTwoModelsSharingAFileName();

    const idle = await scanModelsIn(modelsDir);
    expect(idle.models.map((model) => model.isActive)).toEqual([false, false]);

    runBuiltinServer(`${spelledWithForwardSlashes(modelsDir)}/mistral/../qwen/Квен-14B.Q4_K_M.gguf`);

    expect(await readActiveModels()).toEqual({
      'qwen/Квен-14B.Q4_K_M.gguf': true,
      'Квен-14B.Q4_K_M.gguf': false,
    });
  });

  it('marks no listed model active while the runtime runs a file outside the scanned folders', async () => {
    const modelsDir = await writeTwoModelsSharingAFileName();
    await scanModelsIn(modelsDir);

    runBuiltinServer(path.join(api().dataRoot, 'elsewhere', 'Квен-14B.Q4_K_M.gguf'));

    expect(await readActiveModels()).toEqual({
      'qwen/Квен-14B.Q4_K_M.gguf': false,
      'Квен-14B.Q4_K_M.gguf': false,
    });
  });

  it('answers a directory pick with the folder the dialog returned, opened at the requested one', async () => {
    const pick = vi.fn<DirectoryPicker['pick']>().mockResolvedValue('D:\\Модели\\Новые');
    const { app } = await createTestApi({ overrides: { directoryPicker: { pick } } });
    const response = await app.inject({
      method: 'POST',
      url: '/api/runtime/pick-directory',
      payload: { initialPath: 'D:\\Модели’' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ path: 'D:\\Модели\\Новые' });
    expect(pick).toHaveBeenCalledExactlyOnceWith('D:\\Модели’');
  });

  it('answers a canceled directory pick with a null path', async () => {
    const pick = vi.fn<DirectoryPicker['pick']>().mockResolvedValue(null);
    const { app } = await createTestApi({ overrides: { directoryPicker: { pick } } });
    const response = await app.inject({ method: 'POST', url: '/api/runtime/pick-directory', payload: {} });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ path: null });
    expect(pick).toHaveBeenCalledExactlyOnceWith('');
  });

  it('sends PowerShell the same command line whatever path the caller of the directory pick names', async () => {
    const commandRunner = vi.fn<CommandRunner>().mockResolvedValue({ exitCode: 0, stderr: '', stdout: '' });
    const { app } = await createTestApi({
      overrides: { directoryPicker: createNativeDirectoryPicker({ commandRunner, platform: 'win32' }) },
    });

    for (const quote of ['', '\u2018', '\u2019', '\u201a', '\u201b', "'", '"']) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/runtime/pick-directory',
        payload: { initialPath: `D:\\Модели${quote}; Write-Output INJECTED; #` },
      });

      expect(response.statusCode).toBe(200);
    }

    const commandLines = commandRunner.mock.calls.map(([command, args]) => [command, ...args].join(' '));

    expect(commandLines).toHaveLength(7);
    expect(new Set(commandLines).size).toBe(1);
    expect(commandLines[0]).not.toContain('INJECTED');
  });

  it('rejects blank models directory entries in the config command', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'PUT',
      url: '/api/runtime/config',
      payload: {
        modelsDirs: ['   '],
        port: 5001,
        gpuLayers: 0,
        contextSize: 8192,
        flashAttention: false,
        threads: 0,
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'validation_error' });
  });

  it('accepts an empty models directory list without falling back to defaults', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'PUT',
      url: '/api/runtime/config',
      payload: {
        modelsDirs: [],
        port: 5001,
        gpuLayers: 0,
        contextSize: 8192,
        flashAttention: false,
        threads: 0,
      },
    });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(overview.serverConfig.modelsDirs).toEqual([]);
    expect(overview.models).toEqual([]);
    expect(overview.modelsDirsStatus).toEqual([]);
  });

  it('answers a start with a missing model file with 400 runtime_model_not_found, naming the file in Russian', async () => {
    const { app, dataRoot } = api();
    const modelPath = path.join(dataRoot, 'Удалённая-модель.gguf');
    const response = await app.inject({
      method: 'POST',
      url: '/api/runtime/start',
      payload: {
        modelPath,
        port: 5001,
        gpuLayers: 0,
        contextSize: 8192,
        flashAttention: false,
        threads: 0,
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      code: 'runtime_model_not_found',
      message: `Файл модели не найден: ${modelPath}`,
    });
  });

  it('answers a start body without a model path with 400 validation_error', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/runtime/start',
      payload: {
        port: 5001,
        gpuLayers: 0,
        contextSize: 8192,
        flashAttention: false,
        threads: 0,
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'validation_error' });
  });

  it('rejects a missing mmproj projector before launch, since llama-server would die after starting and bury the cause in its log', async () => {
    const { app, dataRoot } = api();
    const modelPath = path.join(dataRoot, 'model.gguf');
    await fs.writeFile(modelPath, 'gguf', 'utf8');

    const response = await app.inject({
      method: 'POST',
      url: '/api/runtime/start',
      payload: {
        contextSize: 8192,
        flashAttention: false,
        gpuLayers: 0,
        mmprojPath: path.join(dataRoot, 'missing-mmproj.gguf'),
        modelPath,
        port: 5001,
        threads: 0,
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      code: 'runtime_projector_not_found',
      message: `Файл мультимодального проектора (mmproj) не найден: ${path.join(dataRoot, 'missing-mmproj.gguf')}`,
    });
  });

  it('starts the model and reports running', async () => {
    const { app, dataRoot } = api();
    const modelPath = path.join(dataRoot, 'Модели', 'Квен-VL.gguf');
    const mmprojPath = path.join(dataRoot, 'Модели', 'mmproj-Квен-VL.gguf');
    await fs.mkdir(path.dirname(modelPath), { recursive: true });
    await fs.writeFile(modelPath, 'gguf');
    await fs.writeFile(mmprojPath, 'gguf');

    const response = await app.inject({
      method: 'POST',
      url: '/api/runtime/start',
      payload: { ...RUNTIME_CONFIG, mmprojPath, modelPath },
    });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(overview.serverStatus).toMatchObject({ status: 'running', model: 'Квен-VL.gguf', modelPath, port: 5001 });
    expect(overview.serverStatus.pid).not.toBe(process.pid);
    expect(api().fakeRuntime().starts).toEqual([{ ...RUNTIME_CONFIG, mmprojPath, modelPath }]);
  });

  it('stops a running model', async () => {
    const { app, dataRoot } = api();
    runBuiltinServer(path.join(dataRoot, 'Модели', 'Квен-VL.gguf'));

    const response = await app.inject({ method: 'POST', url: '/api/runtime/stop', payload: {} });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(overview.serverStatus).toMatchObject({ status: 'idle', model: null, pid: null });
    expect(api().fakeRuntime().stops).toBe(1);
  });

  it('returns runtime overview after stop on an idle server', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/runtime/stop',
      payload: {},
    });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(overview.serverStatus.status).toBe('idle');
  });

  it('no longer serves POST /api/runtime/install, since setup-llama.bat is the only installer', async () => {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/runtime/install',
      payload: { variant: 'cpu' },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'route_not_found' });
  });
});

describe('runtime control routes on the real llama-server manager, in a project without bin/', () => {
  const api = useTestApi({ runtime: 'real' });

  it('reads llama-server logs from the data root it was given once its in-memory buffer is empty, as after an API restart', async () => {
    const { app, dataRoot } = api();
    await fs.mkdir(path.join(dataRoot, 'logs'), { recursive: true });
    await fs.writeFile(
      path.join(dataRoot, 'logs', 'llm-server.log'),
      'llama_model_loader: loaded meta data\n[stderr] warming up the model\n',
      'utf8',
    );

    const response = await app.inject({
      method: 'GET',
      url: '/api/runtime/logs',
    });
    const logs = RuntimeLogsResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(logs.lines).toEqual(['llama_model_loader: loaded meta data', '[stderr] warming up the model']);
  });

  it('reports a missing llama-server binary as 409 runtime_unavailable', async () => {
    const { app, dataRoot } = api();
    const modelPath = path.join(dataRoot, 'Модели', 'Квен-14B.Q4_K_M.gguf');
    await fs.mkdir(path.dirname(modelPath), { recursive: true });
    await fs.writeFile(modelPath, 'gguf');

    const response = await app.inject({
      method: 'POST',
      url: '/api/runtime/start',
      payload: { ...RUNTIME_CONFIG, modelPath },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'runtime_unavailable' });
    await expect(fs.stat(path.join(dataRoot, '.llm-server.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
