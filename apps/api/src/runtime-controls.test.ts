import fs from 'node:fs/promises';
import path from 'node:path';

import { GenerationReadinessResponseSchema } from '@immersion/contracts/generation';
import {
  type RuntimeConfigCommand,
  RuntimeLogsResponseSchema,
  RuntimeOverviewResponseSchema,
} from '@immersion/contracts/runtime';
import { describe, expect, it, vi } from 'vitest';

import { createNativeDirectoryPicker, type DirectoryPicker } from './modules/runtime/index.js';
import type { CommandRunner } from './platform/process/command-runner.js';
import { CLIENT_DISCONNECT_LOG_MESSAGE, clientDisconnectOutcome } from './test-support/client-disconnect-outcome.js';
import { createDeferred } from './test-support/deferred.js';
import { linkDirectory } from './test-support/link-directory.js';
import { seedRunningLlamaServer } from './test-support/llama-server-seeding.js';
import { useManualLlamaServerStarts } from './test-support/manual-llama-server-starts.js';
import { openSocketRequest } from './test-support/open-socket-request.js';
import { createTestApi } from './test-support/test-api.js';
import { useTestApi } from './test-support/use-test-api.js';

const RUNTIME_CONFIG = { port: 5001, gpuLayers: 0, contextSize: 8192, flashAttention: false, threads: 0 };

function spelledWithForwardSlashes(filePath: string): string {
  return filePath.split(path.sep).join('/');
}

describe('runtime control routes', () => {
  const starts = useManualLlamaServerStarts();
  const api = useTestApi({ llamaServerBinary: true });

  function runBuiltinServer(modelPath: string) {
    return seedRunningLlamaServer(api(), { modelPath });
  }

  async function readServerStatus() {
    const response = await api().app.inject({ method: 'GET', url: '/api/runtime/overview' });

    return RuntimeOverviewResponseSchema.parse(response.json()).serverStatus;
  }

  async function scanModelsIn(...modelsDirs: string[]) {
    const response = await api().app.inject({
      method: 'PUT',
      url: '/api/runtime/config',
      payload: { ...RUNTIME_CONFIG, modelsDirs },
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

  it('returns empty runtime logs while no llama-server has written any', async () => {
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
    const { app, dataRoot, settings } = api();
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
    expect(stored.llmServerConfig).toMatchObject({
      ...command,
      contextSize: 8192,
      modelsDirs: [path.join(dataRoot, 'models')],
    });
  });

  it('merges a partial runtime config into the stored one, so the launch and directory forms never undo each other', async () => {
    const { app, dataRoot, settings } = api();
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
      payload: { modelsDirs: ['Модели'] },
    });

    expect(launchSave.statusCode).toBe(200);
    expect(directorySave.statusCode).toBe(200);
    expect((await settings.read()).llmServerConfig).toEqual({
      modelsDirs: [path.join(dataRoot, 'Модели')],
      port: 5001,
      gpuLayers: 40,
      contextSize: 8192,
      flashAttention: false,
      threads: 0,
    });
  });

  it('stores a relative models directory as an absolute path, so saving the list the overview shows adds no twin', async () => {
    const { app, dataRoot, settings } = api();
    const modelsDir = path.join(dataRoot, 'Модели');
    const addedDir = path.join(dataRoot, 'Другие модели');
    await fs.mkdir(modelsDir);

    const overview = await scanModelsIn('Модели');
    const stored = await settings.read();
    const echoed = await app.inject({
      method: 'PUT',
      url: '/api/runtime/config',
      payload: { modelsDirs: [...overview.serverConfig.modelsDirs, 'Модели', addedDir] },
    });

    expect(overview.serverConfig.modelsDirs).toEqual([modelsDir]);
    expect(stored.llmServerConfig).toMatchObject({ modelsDirs: [modelsDir] });
    expect(echoed.statusCode, echoed.body).toBe(200);
    expect((await settings.read()).llmServerConfig).toMatchObject({ modelsDirs: [modelsDir, addedDir] });
  });

  it('stores a directory once when the command lists it under two spellings', async () => {
    const { dataRoot, settings } = api();
    const modelsDir = path.join(dataRoot, 'Модели');
    await fs.mkdir(modelsDir);
    await fs.writeFile(path.join(modelsDir, 'Квен-14B.Q4_K_M.gguf'), 'gguf');

    const overview = await scanModelsIn(`${spelledWithForwardSlashes(modelsDir)}/./`, 'Модели', modelsDir);

    expect(overview.serverConfig.modelsDirs).toEqual([modelsDir]);
    expect(overview.modelsDirsStatus).toEqual([{ path: modelsDir, exists: true }]);
    expect(overview.models.map((model) => model.name)).toEqual(['Квен-14B.Q4_K_M.gguf']);
    expect((await settings.read()).llmServerConfig).toMatchObject({ modelsDirs: [modelsDir] });
  });

  it('serves the overview and saves one field when other stored runtime values are out of range, keeping those values', async () => {
    const { app, dataRoot, logs, settings } = api();
    const modelsDir = path.join(dataRoot, 'Модели');
    const damaged = { contextSize: -1, modelsDirs: ['Модели', 7], port: 'пять тысяч', splitMode: 'row', threads: 8 };
    await fs.mkdir(modelsDir, { recursive: true });
    await fs.writeFile(path.join(modelsDir, 'Квен-14B.Q4_K_M.gguf'), 'gguf');
    await settings.writeRaw(Buffer.from(JSON.stringify({ userName: 'Тестер', llmServerConfig: damaged })));

    const read = await app.inject({ method: 'GET', url: '/api/runtime/overview' });
    const save = await app.inject({ method: 'PUT', url: '/api/runtime/config', payload: { gpuLayers: 12 } });
    const overview = RuntimeOverviewResponseSchema.parse(read.json());

    expect(read.statusCode, read.body).toBe(200);
    expect(overview.serverConfig).toEqual({
      ...RUNTIME_CONFIG,
      modelsDirs: [modelsDir],
      threads: 8,
    });
    expect(overview.models.map((model) => model.name)).toEqual(['Квен-14B.Q4_K_M.gguf']);
    expect(save.statusCode, save.body).toBe(200);
    expect(JSON.parse(await fs.readFile(settings.path, 'utf8'))).toEqual({
      userName: 'Тестер',
      llmServerConfig: { ...damaged, gpuLayers: 12 },
    });
    expect(logs.lines.filter((line) => line.level === 'warn').map((line) => line.fields)).toEqual([
      [
        'llmServerConfig.modelsDirs.1',
        'llmServerConfig.port',
        'llmServerConfig.contextSize',
        'llmServerConfig.splitMode',
      ],
    ]);
  });

  it('shows the default port while none is stored, whatever port the running server took', async () => {
    await seedRunningLlamaServer(api(), { modelPath: path.join(api().dataRoot, 'Квен-14B.Q4_K_M.gguf'), port: 6011 });

    const response = await api().app.inject({ method: 'GET', url: '/api/runtime/overview' });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());

    expect(overview.serverStatus.port).toBe(6011);
    expect(overview.serverConfig.port).toBe(5001);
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

    await runBuiltinServer(`${spelledWithForwardSlashes(modelsDir)}/mistral/../qwen/Квен-14B.Q4_K_M.gguf`);

    expect(await readActiveModels()).toEqual({
      'qwen/Квен-14B.Q4_K_M.gguf': true,
      'Квен-14B.Q4_K_M.gguf': false,
    });
  });

  it('marks the one listed model active when it was started through the other stored link to its folder', async (context) => {
    const modelsDir = await writeTwoModelsSharingAFileName();
    const link = path.join(api().dataRoot, 'Ссылка на модели');
    await linkDirectory(context, modelsDir, link);
    await api().settings.patch({ llmServerConfig: { ...RUNTIME_CONFIG, modelsDirs: [modelsDir, link] } });

    await runBuiltinServer(path.join(link, 'qwen', 'Квен-14B.Q4_K_M.gguf'));

    expect(await readActiveModels()).toEqual({
      'qwen/Квен-14B.Q4_K_M.gguf': true,
      'Квен-14B.Q4_K_M.gguf': false,
    });
  });

  it('marks only the started name active when a link to a nested folder lists its model under two names', async (context) => {
    const modelsDir = path.join(api().dataRoot, 'Модели');
    const folder = path.join(modelsDir, 'Автор', 'Гемма');
    const link = path.join(api().dataRoot, 'Ссылка на Гемму');
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'Гемма-12B.gguf'), 'gguf');
    await linkDirectory(context, folder, link);
    await scanModelsIn(modelsDir, link);

    await runBuiltinServer(path.join(folder, 'Гемма-12B.gguf'));

    expect(await readActiveModels()).toEqual({
      'Автор/Гемма/Гемма-12B.gguf': true,
      'Гемма-12B.gguf': false,
    });
  });

  it('marks no listed model active while the runtime runs a file outside the scanned folders', async () => {
    const modelsDir = await writeTwoModelsSharingAFileName();
    await scanModelsIn(modelsDir);

    await runBuiltinServer(path.join(api().dataRoot, 'elsewhere', 'Квен-14B.Q4_K_M.gguf'));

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
    expect(pick).toHaveBeenCalledExactlyOnceWith('D:\\Модели’', { signal: expect.any(AbortSignal) });
  });

  it('answers a canceled directory pick with a null path', async () => {
    const pick = vi.fn<DirectoryPicker['pick']>().mockResolvedValue(null);
    const { app } = await createTestApi({ overrides: { directoryPicker: { pick } } });
    const response = await app.inject({ method: 'POST', url: '/api/runtime/pick-directory', payload: {} });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ path: null });
    expect(pick).toHaveBeenCalledExactlyOnceWith('', { signal: expect.any(AbortSignal) });
  });

  it('stops a directory pick when the client disconnects, and logs it as a disconnect, not as a server error', async () => {
    const opened = createDeferred();
    const directoryPicker: DirectoryPicker = {
      pick: (_initialPath, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
          opened.resolve();
        }),
    };
    const testApi = await createTestApi({ overrides: { directoryPicker } });
    const client = openSocketRequest(`${await testApi.listen()}/api/runtime/pick-directory`, {});
    await opened.promise;
    const outcome = clientDisconnectOutcome(testApi.logs);

    await client.disconnect();

    expect(await outcome).toMatchObject({ level: 'info', msg: CLIENT_DISCONNECT_LOG_MESSAGE });
    expect(testApi.logs.lines.filter((line) => line.level === 'error')).toEqual([]);
  });

  it('answers a directory picker that failed with a message to type the path, and logs the failure once with its cause', async () => {
    const initialPath = '/home/me/Модели';
    const cause = new Error(`Command failed: zenity --filename=${initialPath}/ (Нет доступа)`);
    const commandRunner = vi.fn<CommandRunner>().mockRejectedValue(cause);
    const { app, logs } = await createTestApi({
      overrides: { directoryPicker: createNativeDirectoryPicker({ commandRunner, platform: 'linux' }) },
    });
    const response = await app.inject({
      method: 'POST',
      url: '/api/runtime/pick-directory',
      payload: { initialPath },
    });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toEqual({
      code: 'directory_picker_failed',
      message: 'Не удалось открыть системный диалог выбора каталога. Введите путь вручную.',
    });
    expect(logs.lines.filter((line) => line.level === 'error')).toEqual([
      expect.objectContaining({
        code: 'directory_picker_failed',
        err: expect.objectContaining({ message: expect.stringContaining(cause.message) }),
        statusCode: 502,
      }),
    ]);
  });

  it('sends PowerShell the same command line whatever path the caller of the directory pick names', async () => {
    const commandRunner = vi
      .fn<CommandRunner>()
      .mockResolvedValue({ exitCode: 0, stderr: '', stdout: '{"path":null}\r\n' });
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
    const { app, dataRoot, llamaServer, projectRoot } = api();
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
    const { serverStatus: answered } = RuntimeOverviewResponseSchema.parse(response.json());
    await starts.finish(api());
    const settled = await readServerStatus();
    const pid = llamaServer.launchedPid();

    expect(response.statusCode).toBe(200);
    expect(answered).toMatchObject({ status: 'starting', model: 'Квен-VL.gguf', modelPath, pid, port: 5001 });
    expect(settled).toEqual({ ...answered, status: 'running' });
    expect(pid).not.toBe(process.pid);
    expect(llamaServer.launches).toEqual([
      {
        args: [
          ...['-m', modelPath, '-ngl', '0', '-c', '8192', '--host', '127.0.0.1', '--port', '5001'],
          ...['--mmproj', mmprojPath],
        ],
        executablePath: path.join(projectRoot, 'bin', 'llama-server'),
        pid,
      },
    ]);
  });

  it('reports a model started from a subfolder under its listed name, though its start path is spelled another way', async () => {
    const modelsDir = await writeTwoModelsSharingAFileName();
    await scanModelsIn(modelsDir);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/runtime/start',
      payload: {
        ...RUNTIME_CONFIG,
        modelPath: `${spelledWithForwardSlashes(modelsDir)}/mistral/../qwen/Квен-14B.Q4_K_M.gguf`,
      },
    });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());

    expect(response.statusCode, response.body).toBe(200);
    expect(overview.serverStatus.model).toBe('qwen/Квен-14B.Q4_K_M.gguf');
    expect(overview.models.filter((model) => model.isActive).map((model) => model.name)).toEqual([
      overview.serverStatus.model,
    ]);
  });

  it('renames the running model with the list when a saved folder changes its listed name', async () => {
    const modelsDir = await writeTwoModelsSharingAFileName();
    const nestedDir = path.join(modelsDir, 'qwen');
    await scanModelsIn(modelsDir);
    await runBuiltinServer(path.join(nestedDir, 'Квен-14B.Q4_K_M.gguf'));

    const fromRoot = await scanModelsIn(modelsDir);
    const fromNested = await scanModelsIn(nestedDir);
    const endpoint = await api().modules.runtime.getRunningRuntimeEndpoint();

    expect(fromRoot.serverStatus.model).toBe('qwen/Квен-14B.Q4_K_M.gguf');
    expect(fromNested.serverStatus.model).toBe('Квен-14B.Q4_K_M.gguf');
    expect(endpoint?.model).toBe('Квен-14B.Q4_K_M.gguf');
  });

  it('keeps the current listed name when a slower scan of the folders saved before ends last', async () => {
    const modelsDir = await writeTwoModelsSharingAFileName();
    const nestedDir = path.join(modelsDir, 'qwen');
    await scanModelsIn(nestedDir);
    await runBuiltinServer(path.join(nestedDir, 'Квен-14B.Q4_K_M.gguf'));
    const slowWalkStarted = createDeferred();
    const slowWalkReleased = createDeferred();
    vi.spyOn(fs, 'opendir').mockImplementationOnce(async (...folder) => {
      slowWalkStarted.resolve();
      await slowWalkReleased.promise;
      return fs.opendir(...folder);
    });

    const slowSave = scanModelsIn(modelsDir);
    await slowWalkStarted.promise;
    await scanModelsIn(nestedDir);
    slowWalkReleased.resolve();
    await slowSave;
    const endpoint = await api().modules.runtime.getRunningRuntimeEndpoint();

    expect(endpoint?.model).toBe('Квен-14B.Q4_K_M.gguf');
  });

  it('adopts a llama-server recorded under its bare file name and serves it under its listed name', async () => {
    const { app, dataRoot, llamaServer, modules, settings } = api();
    const modelPath = path.join(dataRoot, 'Модели', 'Автор', 'Квен-14B.gguf');
    await fs.mkdir(path.dirname(modelPath), { recursive: true });
    await fs.writeFile(modelPath, 'gguf');
    await settings.patch({ llmServerConfig: { modelsDirs: [path.join(dataRoot, 'Модели')] } });

    const pid = await seedRunningLlamaServer(api(), { modelName: 'Квен-14B.gguf', modelPath });
    const endpoint = await modules.runtime.getRunningRuntimeEndpoint();
    const response = await app.inject({ method: 'GET', url: '/api/runtime/overview' });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());

    expect(endpoint?.model).toBe('Автор/Квен-14B.gguf');
    expect(overview.serverStatus).toMatchObject({ model: 'Автор/Квен-14B.gguf', modelPath, pid, status: 'running' });
    expect(overview.models).toMatchObject([{ isActive: true, name: 'Автор/Квен-14B.gguf' }]);
    expect(llamaServer.launches).toEqual([]);
    expect(llamaServer.kills).toEqual([]);
  });

  it('stops a running model', async () => {
    const { app, dataRoot, llamaServer } = api();
    const pid = await runBuiltinServer(path.join(dataRoot, 'Модели', 'Квен-VL.gguf'));

    const response = await app.inject({ method: 'POST', url: '/api/runtime/stop', payload: {} });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(overview.serverStatus).toMatchObject({ status: 'idle', model: null, pid: null });
    expect(llamaServer.kills).toEqual([pid]);
  });

  it.each([
    { code: 'validation_error', request: {}, sent: 'no body', statusCode: 400 },
    {
      code: 'validation_error',
      request: { headers: { 'content-type': 'text/plain;charset=UTF-8' }, payload: '{}' },
      sent: 'a text/plain body',
      statusCode: 400,
    },
    {
      code: 'unsupported_media_type',
      request: { headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: 'a=1' },
      sent: 'a form-encoded body',
      statusCode: 415,
    },
    {
      code: 'unsupported_media_type',
      request: { headers: { 'content-type': 'multipart/form-data; boundary=x' }, payload: '--x--' },
      sent: 'a multipart body',
      statusCode: 415,
    },
    {
      code: 'unsupported_media_type',
      request: { payload: '{}' },
      sent: 'a body without a content type',
      statusCode: 415,
    },
  ])('refuses a stop with $sent, which any web page can send without a preflight, and leaves the model running', async ({
    code,
    request,
    statusCode,
  }) => {
    const { app, dataRoot, llamaServer } = api();
    const pid = await runBuiltinServer(path.join(dataRoot, 'Модели', 'Квен-VL.gguf'));

    const response = await app.inject({ ...request, method: 'POST', url: '/api/runtime/stop' });

    expect(response.statusCode, response.body).toBe(statusCode);
    expect(response.json()).toMatchObject({ code });
    expect(await readServerStatus()).toMatchObject({ pid, status: 'running' });
    expect(llamaServer.kills).toEqual([]);
  });

  it.each([
    { code: 'invalid_request', payload: '' },
    { code: 'validation_error', payload: 'null' },
    { code: 'validation_error', payload: '[]' },
  ])('refuses a stop whose JSON body is $payload instead of an object, and leaves the model running', async ({
    code,
    payload,
  }) => {
    const { app, dataRoot, llamaServer } = api();
    const pid = await runBuiltinServer(path.join(dataRoot, 'Модели', 'Квен-VL.gguf'));

    const response = await app.inject({
      headers: { 'content-type': 'application/json' },
      method: 'POST',
      payload,
      url: '/api/runtime/stop',
    });

    expect(response.statusCode, response.body).toBe(400);
    expect(response.json()).toMatchObject({ code });
    expect(await readServerStatus()).toMatchObject({ pid, status: 'running' });
    expect(llamaServer.kills).toEqual([]);
  });

  it('says in the overview and the readiness that a server is stopping, until it is gone', async () => {
    const { app, dataRoot, llamaServer, settings } = api();
    const modelPath = path.join(dataRoot, 'Квен-14B.gguf');
    await settings.patch({ backendMode: 'builtin' });
    const pid = await runBuiltinServer(modelPath);
    const killed = createDeferred<void>();
    const kill = vi.spyOn(llamaServer.processControl, 'kill').mockReturnValue(killed.promise);

    const stopping = app.inject({ method: 'POST', url: '/api/runtime/stop', payload: {} });
    await expect.poll(() => kill.mock.calls).toEqual([[pid]]);
    const stoppingStatus = await readServerStatus();
    const readiness = GenerationReadinessResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/generation/readiness' })).json(),
    );
    llamaServer.alive.delete(pid);
    killed.resolve();
    const stopped = await stopping;

    expect(stoppingStatus).toMatchObject({ error: null, modelPath, pid, status: 'stopping' });
    expect(readiness).toMatchObject({ issue: { code: 'builtin_runtime_stopping' }, status: 'blocked' });
    expect(stopped.statusCode).toBe(200);
    await expect.poll(readServerStatus).toMatchObject({ modelPath: null, status: 'idle' });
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

describe('runtime control routes in a project without bin/', () => {
  const api = useTestApi();

  it('serves the lines llama-server wrote to its log file in the data root', async () => {
    const { app, dataRoot } = api();
    await fs.mkdir(path.join(dataRoot, 'logs'), { recursive: true });
    await fs.writeFile(
      path.join(dataRoot, 'logs', 'llm-server.log'),
      'llama_model_loader: loaded meta data\nwarming up the model\n',
      'utf8',
    );

    const response = await app.inject({
      method: 'GET',
      url: '/api/runtime/logs',
    });
    const logs = RuntimeLogsResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(logs.lines).toEqual(['llama_model_loader: loaded meta data', 'warming up the model']);
  });

  it('answers a log that cannot be read with 500 and a message for the logs card, not with an empty log', async () => {
    const { app, dataRoot } = api();
    const logPath = path.join(dataRoot, 'logs', 'llm-server.log');
    await fs.mkdir(logPath, { recursive: true });

    const response = await app.inject({ method: 'GET', url: '/api/runtime/logs' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      code: 'runtime_log_unreadable',
      message: `Не удалось прочитать файл логов llama-server: ${logPath}.`,
    });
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
