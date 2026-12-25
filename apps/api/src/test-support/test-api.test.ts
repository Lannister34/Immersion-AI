import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';

import { HealthResponseSchema } from '@immersion/contracts/system';
import { describe, expect, it, onTestFinished } from 'vitest';

import { findProjectRoot } from '../config/find-project-root.js';
import { LlmProcessManager } from '../modules/runtime/index.js';
import { FakeLlamaServerHost } from './fake-llama-server-host.js';
import { requestOverSocket } from './socket-request.js';
import { createTestApi } from './test-api.js';

const committedSmokeSettings = fileURLToPath(new URL('../../testdata/smoke-data/user-settings.json', import.meta.url));

function isInside(parent: string, child: string) {
  const relative = path.relative(fs.realpathSync(parent), fs.realpathSync(child));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

describe('createTestApi', () => {
  it('gives the test a temporary project with an empty data root inside it, away from the repository', async () => {
    const api = await createTestApi();

    expect(api.dataRoot).toBe(path.join(api.projectRoot, 'data'));
    expect(api.dependencies.config).toMatchObject({ dataRoot: api.dataRoot, projectRoot: api.projectRoot });
    expect(fs.readdirSync(api.dataRoot)).toEqual([]);
    expect(isInside(os.tmpdir(), api.projectRoot)).toBe(true);
    expect(isInside(findProjectRoot(import.meta.dirname), api.projectRoot)).toBe(false);
  });

  it('serves a copy of the smoke fixture, so a write never reaches the committed files', async () => {
    const committedBefore = fs.readFileSync(committedSmokeSettings, 'utf8');
    const api = await createTestApi({ fixture: 'smoke' });

    expect((await api.settings.read()).userName).toBe('Тестер');
    expect(fs.existsSync(path.join(api.dataRoot, 'models', 'nested', 'secondary.gguf'))).toBe(true);

    const response = await api.app.inject({
      method: 'PUT',
      url: '/api/settings/profile',
      payload: {
        messageFormatting: { actionsItalic: true, quotesHighlighted: false },
        responseLanguage: 'ru',
        streamingEnabled: true,
        systemPromptTemplate: '',
        thinkingEnabled: false,
        userName: 'Переименован',
        userPersona: '',
      },
    });

    expect(response.statusCode).toBe(200);
    expect((await api.settings.read()).userName).toBe('Переименован');
    expect(fs.readFileSync(committedSmokeSettings, 'utf8')).toBe(committedBefore);
  });

  it('building a test API leaves process.env and globalThis.fetch untouched', async () => {
    const environmentBefore = { ...process.env };
    const globalFetch = globalThis.fetch;
    const api = await createTestApi({ fixture: 'smoke' });
    const overview = await api.app.inject({ method: 'GET', url: '/api/runtime/overview' });

    expect(overview.statusCode).toBe(200);
    expect({ ...process.env }).toEqual(environmentBefore);
    expect(globalThis.fetch).toBe(globalFetch);
  });

  it('hands the app the harness HTTP stub, clock and logger', async () => {
    const api = await createTestApi();

    expect(api.dependencies.httpFetch).toBe(api.http.fetch);
    expect(api.dependencies.clock).toBe(api.clock);
    expect(api.dependencies.logger).toBe(api.logs.logger);
  });

  it('fails a directory pick no test arranged instead of opening a dialog on the machine that runs the tests', async () => {
    const api = await createTestApi();
    const response = await api.app.inject({ method: 'POST', url: '/api/runtime/pick-directory', payload: {} });

    expect(response.statusCode).toBe(500);
    expect(api.logs.lines).toContainEqual(
      expect.objectContaining({
        err: expect.objectContaining({ message: expect.stringContaining('Unexpected directory pick in a test') }),
      }),
    );
  });

  it('runs the real llama-server manager on a host that starts no process', async () => {
    const api = await createTestApi();

    expect(api.dependencies.runtimeProcess).toBeInstanceOf(LlmProcessManager);
    expect(api.llamaServer).toBeInstanceOf(FakeLlamaServerHost);
    expect(api.dependencies.llamaServerHost).toBe(api.llamaServer);
  });

  it('puts an empty llama-server into the temporary project only when asked to', async () => {
    const without = await createTestApi();
    const withBinary = await createTestApi({ llamaServerBinary: true });
    const executablePath = path.join(withBinary.projectRoot, 'bin', 'llama-server');

    expect(without.dependencies.runtimeProcess.getEngineInfo()).toMatchObject({ executablePath: null, found: false });
    expect(withBinary.dependencies.runtimeProcess.getEngineInfo()).toMatchObject({ executablePath, found: true });
    expect(fs.statSync(executablePath).size).toBe(0);
  });

  it('starts the clock the app reads where the options say', async () => {
    const api = await createTestApi({ clock: { start: new Date('2026-10-15T09:30:00.000Z'), stepMs: 0 } });

    expect(api.dependencies.clock.now().toISOString()).toBe('2026-10-15T09:30:00.000Z');
  });

  it('configures the app from the environment option, silent by default', async () => {
    const quiet = await createTestApi();
    const configured = await createTestApi({
      environment: { IMMERSION_LOG_LEVEL: 'warn', IMMERSION_WEB_PORT: '5173' },
    });

    expect(quiet.dependencies.config.logLevel).toBe('silent');
    expect(configured.dependencies.config).toMatchObject({ logLevel: 'warn', webPort: 5173 });
  });

  it('refuses an environment that names the data root, which the harness owns', async () => {
    await expect(createTestApi({ environment: { IMMERSION_DATA_ROOT: '/somewhere/else' } })).rejects.toThrow(
      'createTestApi owns IMMERSION_DATA_ROOT',
    );
  });

  it('listens once, on a loopback port the system picks, and serves the app there', async () => {
    const api = await createTestApi({ clock: { start: new Date('2026-10-15T09:30:00.000Z'), stepMs: 0 } });

    const origin = await api.listen();
    const response = await requestOverSocket(`${origin}/health`);

    expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u);
    expect(origin).not.toBe('http://127.0.0.1:0');
    expect(await api.listen()).toBe(origin);
    expect(response.status).toBe(200);
    expect(HealthResponseSchema.parse(JSON.parse(response.body))).toEqual({
      service: 'api',
      status: 'ok',
      timestamp: '2026-10-15T09:30:00.000Z',
    });
  });

  it('closes the app and removes the temporary project once the test finishes', async () => {
    let projectRoot = '';
    let closed = false;
    onTestFinished(() => {
      expect(closed).toBe(true);
      expect(fs.existsSync(projectRoot)).toBe(false);
    });

    const api = await createTestApi();
    projectRoot = api.projectRoot;
    api.app.addHook('onClose', async () => {
      closed = true;
    });
    await api.app.ready();

    expect(fs.existsSync(projectRoot)).toBe(true);
  });
});
