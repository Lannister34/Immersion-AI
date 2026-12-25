import fs from 'node:fs/promises';
import path from 'node:path';

import { type RuntimeLaunchConfig, RuntimeOverviewResponseSchema } from '@immersion/contracts/runtime';
import type { LightMyRequestResponse } from 'fastify';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { createDeferred } from './test-support/deferred.js';
import {
  leaveLlamaServerBehind,
  type SeededLlamaServer,
  seedRunningLlamaServer,
} from './test-support/llama-server-seeding.js';
import { useTestApi } from './test-support/use-test-api.js';

const PORT = 6006;
const LAUNCH: RuntimeLaunchConfig = { contextSize: 32_256, flashAttention: true, gpuLayers: 40, threads: 6 };
const STARTUP_TIMEOUT_MS = 5 * 60 * 1000;
const HEALTH_POLL_MS = 500;
const FORCE_KILL_DELAY_MS = 5_000;
const STOP_ANSWER_MS = 5_000;

describe('runtime commands take turns', () => {
  const api = useTestApi({ llamaServerBinary: true });

  beforeEach(async () => {
    await fs.mkdir(modelsDirectory(), { recursive: true });
    await Promise.all([modelPath('Квен.gguf'), modelPath('Гемма.gguf')].map((file) => fs.writeFile(file, 'gguf')));
    await api().settings.patch({ llmServerConfig: { modelsDirs: [modelsDirectory()] } });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
  });

  function modelsDirectory(): string {
    return path.join(api().dataRoot, 'Модели');
  }

  function modelPath(name: string): string {
    return path.join(modelsDirectory(), name);
  }

  function serverState() {
    return api().dependencies.runtimeProcess.getState();
  }

  function launchedModels(): string[] {
    return api().llamaServer.launches.map(({ args }) => path.basename(args[args.indexOf('-m') + 1] ?? ''));
  }

  function launchedContextSizes(): number[] {
    return api().llamaServer.launches.map(({ args }) => Number(args[args.indexOf('-c') + 1]));
  }

  function start(model = 'Квен.gguf') {
    return api().app.inject({
      method: 'POST',
      payload: { ...LAUNCH, modelPath: modelPath(model), port: PORT },
      url: '/api/runtime/start',
    });
  }

  function stop(): Promise<LightMyRequestResponse> {
    return api().app.inject({ method: 'POST', payload: {}, url: '/api/runtime/stop' });
  }

  function applyContext(contextSize: number) {
    return api().app.inject({ method: 'POST', payload: { contextSize }, url: '/api/runtime/apply-context' });
  }

  async function overviewStatus() {
    const response = await api().app.inject({ method: 'GET', url: '/api/runtime/overview' });

    return RuntimeOverviewResponseSchema.parse(response.json()).serverStatus.status;
  }

  function statusOf(response: LightMyRequestResponse) {
    expect(response.statusCode, response.body).toBe(200);

    return RuntimeOverviewResponseSchema.parse(response.json()).serverStatus;
  }

  function recordedModel(): SeededLlamaServer {
    return { launchConfig: LAUNCH, modelPath: modelPath('Квен.gguf'), port: PORT };
  }

  function runModel(): Promise<number> {
    return seedRunningLlamaServer(api(), recordedModel());
  }

  function watchAnswer(answer: Promise<unknown>): () => boolean {
    let isAnswered = false;
    void answer.then(() => {
      isAnswered = true;
    });

    return () => isAnswered;
  }

  async function saveAnotherModelsFolder(): Promise<void> {
    const response = await api().app.inject({
      method: 'PUT',
      payload: { modelsDirs: [path.join(api().dataRoot, 'Другие модели')] },
      url: '/api/runtime/config',
    });

    expect(response.statusCode, response.body).toBe(200);
  }

  function holdIdentityCheck() {
    const { identityProbe } = api().llamaServer;
    const { read } = identityProbe;
    const entered = createDeferred();
    const released = createDeferred();
    vi.spyOn(identityProbe, 'read').mockImplementationOnce(async (...asked) => {
      entered.resolve();
      await released.promise;

      return read(...asked);
    });

    return { entered: entered.promise, release: () => released.resolve() };
  }

  function holdNextFolderWalk() {
    const entered = createDeferred();
    const released = createDeferred();
    vi.spyOn(fs, 'opendir').mockImplementationOnce(async (...folder) => {
      entered.resolve();
      await released.promise;

      return fs.opendir(...folder);
    });

    return { entered: entered.promise, release: () => released.resolve() };
  }

  it('launches one llama-server for two overlapping identical starts, as from two open tabs', async () => {
    const answers = await Promise.all([start(), start()]);

    expect(answers.map((answer) => statusOf(answer).status)).toEqual(['starting', 'starting']);
    expect(launchedModels()).toEqual(['Квен.gguf']);
    expect(api().llamaServer.terminations).toEqual([]);
  });

  it('runs only the later of two overlapping different starts, launched once the first server is gone', async () => {
    const { llamaServer } = api();
    const aliveAtLaunch: number[] = [];
    const { launch } = llamaServer.launcher;
    vi.spyOn(llamaServer.launcher, 'launch').mockImplementation((...launched) => {
      aliveAtLaunch.push(llamaServer.alive.size);

      return launch(...launched);
    });

    await Promise.all([start('Квен.gguf'), start('Гемма.gguf')]);

    expect(launchedModels()).toEqual(['Квен.gguf', 'Гемма.gguf']);
    expect(aliveAtLaunch).toEqual([0, 0]);
    expect([...llamaServer.alive]).toEqual([llamaServer.launchedPid(1)]);
    expect(serverState()).toMatchObject({ pid: llamaServer.launchedPid(1), status: 'starting' });
  });

  it('keeps an adopted model loaded when it is started again exactly as it runs', async () => {
    const pid = await runModel();

    const answer = await start();

    expect(statusOf(answer)).toMatchObject({ launchConfig: LAUNCH, pid, status: 'running' });
    expect(api().llamaServer.kills).toEqual([]);
    expect(launchedModels()).toEqual([]);
  });

  it('keeps a model whose recorded server the boot is still checking when it is started exactly as it runs', async () => {
    const pid = await leaveLlamaServerBehind(api(), recordedModel());
    const check = holdIdentityCheck();
    const reconnecting = api().modules.runtime.reconnect();
    await check.entered;

    const starting = start();
    expect(await overviewStatus()).toBe('starting');
    check.release();
    await reconnecting;

    expect(statusOf(await starting)).toMatchObject({ pid, status: 'running' });
    expect(api().llamaServer.kills).toEqual([]);
    expect(launchedModels()).toEqual([]);
  });

  it('applies a context sent while the boot still checks the recorded server, instead of answering that no model runs', async () => {
    await leaveLlamaServerBehind(api(), recordedModel());
    const check = holdIdentityCheck();
    const reconnecting = api().modules.runtime.reconnect();
    await check.entered;

    const applying = applyContext(48_000);
    expect(await overviewStatus()).toBe('starting');
    check.release();
    await reconnecting;
    await expect.poll(launchedContextSizes).toEqual([48_000]);
    await vi.advanceTimersByTimeAsync(HEALTH_POLL_MS);

    expect(statusOf(await applying)).toMatchObject({ launchConfig: { contextSize: 48_000 }, status: 'running' });
  });

  it('ends a load that apply-context waits for when it times out, and launches the previous context only once that server is gone', async () => {
    const { llamaServer } = api();
    await runModel();
    const applying = applyContext(48_000);
    await expect.poll(launchedContextSizes).toEqual([48_000]);
    llamaServer.setHealthy(PORT, false);
    llamaServer.ignoreTermination(llamaServer.launchedPid());

    await vi.advanceTimersByTimeAsync(STARTUP_TIMEOUT_MS);
    expect(llamaServer.terminations).toEqual([llamaServer.launchedPid()]);
    await vi.advanceTimersByTimeAsync(FORCE_KILL_DELAY_MS - 1);
    expect(launchedContextSizes()).toEqual([48_000]);
    llamaServer.setHealthy(PORT, true);
    await vi.advanceTimersByTimeAsync(1);
    await expect.poll(launchedContextSizes).toEqual([48_000, 32_256]);
    expect(llamaServer.alive.has(llamaServer.launchedPid())).toBe(false);
    await vi.advanceTimersByTimeAsync(HEALTH_POLL_MS);
    const answer = await applying;

    expect(answer.statusCode).toBe(502);
    expect(answer.json()).toMatchObject({ code: 'runtime_context_apply_failed' });
    expect(serverState()).toMatchObject({ launchConfig: LAUNCH, status: 'running' });
  });

  it('answers a stop with stopping 5 seconds after it was sent while «Применить» loads the model, and stops that model once it has loaded', async () => {
    const { llamaServer } = api();
    await runModel();
    const applying = applyContext(48_000);
    await expect.poll(() => serverState().status).toBe('starting');
    llamaServer.setHealthy(PORT, false);

    const stopping = stop();
    const isAnswered = watchAnswer(stopping);
    await expect.poll(() => serverState().status).toBe('stopping');
    await vi.advanceTimersByTimeAsync(STOP_ANSWER_MS - 1);
    expect(isAnswered()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const answer = statusOf(await stopping);
    const terminationsAtAnswer = [...llamaServer.terminations];
    llamaServer.setHealthy(PORT, true);
    await vi.advanceTimersByTimeAsync(HEALTH_POLL_MS);
    const applied = await applying;

    expect(answer).toMatchObject({ error: null, pid: llamaServer.launchedPid(), status: 'stopping' });
    expect(terminationsAtAnswer).toEqual([]);
    expect(applied.statusCode, applied.body).toBe(200);
    await expect.poll(overviewStatus).toBe('idle');
    expect(llamaServer.terminations).toEqual([llamaServer.launchedPid()]);
    expect(launchedContextSizes()).toEqual([48_000]);
  });

  it('says stopping, never idle, while a stop waits behind a start that has launched nothing yet, so llm_unload does not go on', async () => {
    const folderWalk = holdNextFolderWalk();
    const starting = start();
    await folderWalk.entered;
    await saveAnotherModelsFolder();
    expect(await overviewStatus()).toBe('idle');

    const stopping = stop();
    await expect.poll(() => serverState().status).toBe('stopping');
    await vi.advanceTimersByTimeAsync(STOP_ANSWER_MS);
    const answer = statusOf(await stopping);
    const polled = await overviewStatus();
    folderWalk.release();
    await starting;

    expect(answer).toMatchObject({ error: null, model: null, pid: null, status: 'stopping' });
    expect(polled).toBe('stopping');
    await expect.poll(overviewStatus).toBe('idle');
    expect(launchedModels()).toEqual(['Квен.gguf']);
    expect(api().llamaServer.terminations).toEqual([api().llamaServer.launchedPid()]);
  });

  it('refuses a context whose turn comes while a stop waits behind it, instead of loading a model that is about to be stopped', async () => {
    const pid = await leaveLlamaServerBehind(api(), recordedModel());
    const bootCheck = holdIdentityCheck();
    const reconnecting = api().modules.runtime.reconnect();
    await bootCheck.entered;
    const stopCheck = holdIdentityCheck();

    const applying = applyContext(48_000);
    const isApplyAnswered = watchAnswer(applying);
    const stopping = stop();
    await expect.poll(() => serverState().status).toBe('stopping');
    bootCheck.release();
    await reconnecting;
    await stopCheck.entered;
    await expect.poll(isApplyAnswered).toBe(true);
    const refusal = await applying;
    const killsAtRefusal = [...api().llamaServer.kills];
    stopCheck.release();

    expect(refusal.statusCode, refusal.body).toBe(409);
    expect(refusal.json()).toMatchObject({ code: 'runtime_not_running' });
    expect(killsAtRefusal).toEqual([]);
    expect(statusOf(await stopping).status).toBe('idle');
    expect(await overviewStatus()).toBe('idle');
    expect(api().llamaServer.kills).toEqual([pid]);
    expect(launchedModels()).toEqual([]);
  });

  it('starts the model again after a stop, though a start with the same settings is otherwise left alone', async () => {
    await start();

    const [, restarted] = await Promise.all([stop(), start()]);

    expect(statusOf(restarted)).toMatchObject({ pid: api().llamaServer.launchedPid(1), status: 'starting' });
    expect(api().llamaServer.terminations).toEqual([api().llamaServer.launchedPid()]);
  });
});
