import { ImportChatCommandSchema } from '@immersion/contracts/chats';
import { ApiProblemSchema } from '@immersion/contracts/problems';
import { ProvidersOverviewResponseSchema } from '@immersion/contracts/providers';
import { RuntimeOverviewResponseSchema } from '@immersion/contracts/runtime';
import { SettingsOverviewResponseSchema } from '@immersion/contracts/settings';
import { HealthResponseSchema } from '@immersion/contracts/system';
import { describe, expect, it } from 'vitest';

import { createTestApi } from './test-support/test-api.js';
import { useTestApi } from './test-support/use-test-api.js';

describe('buildApiApp', () => {
  it('serves the health contract', async () => {
    const { app } = await createTestApi();
    const response = await app.inject({
      method: 'GET',
      url: '/health',
    });

    expect(response.statusCode).toBe(200);
    expect(HealthResponseSchema.parse(response.json())).toMatchObject({
      service: 'api',
      status: 'ok',
    });
  });

  it('redirects the API root to the web chat route', async () => {
    const { app } = await createTestApi();
    const response = await app.inject({
      headers: {
        host: '192.168.31.216:4787',
      },
      method: 'GET',
      url: '/',
    });

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('http://192.168.31.216:4788/chat');
  });

  it('redirects the API root to the configured web port', async () => {
    const { app } = await createTestApi({ environment: { IMMERSION_WEB_PORT: '5173' } });
    const response = await app.inject({
      headers: {
        host: '127.0.0.1:4787',
      },
      method: 'GET',
      url: '/',
    });

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('http://127.0.0.1:5173/chat');
  });

  it('allows cross-origin calls from the configured web origins only', async () => {
    const { app } = await createTestApi({ environment: { IMMERSION_WEB_PORT: '5173' } });
    const allowed = await app.inject({
      headers: { origin: 'http://127.0.0.1:5173' },
      method: 'GET',
      url: '/health',
    });
    const refused = await app.inject({
      headers: { origin: 'http://127.0.0.1:4173' },
      method: 'GET',
      url: '/health',
    });

    expect(allowed.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');
    expect(refused.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('serves a write from an origin it does not list, as the dev server proxies a LAN page, only without CORS headers', async () => {
    const { app } = await createTestApi();
    const response = await app.inject({
      headers: { host: '127.0.0.1:4787', origin: 'http://192.168.31.216:4788' },
      method: 'PATCH',
      payload: { mode: 'builtin' },
      url: '/api/providers/settings',
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('stamps /health with the injected clock', async () => {
    const { app } = await createTestApi({ clock: { start: new Date('2026-10-15T09:30:00.000Z'), stepMs: 0 } });
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(HealthResponseSchema.parse(response.json()).timestamp).toBe('2026-10-15T09:30:00.000Z');
  });

  it('answers /health with and without a trailing slash, as before the system module', async () => {
    const { app } = await createTestApi();
    const responses = await Promise.all(['/health', '/health/'].map((url) => app.inject({ method: 'GET', url })));

    expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);
  });

  it('answers an unknown /api route with a 404 ApiProblem', async () => {
    const { app } = await createTestApi();

    const response = await app.inject({ method: 'GET', url: '/api/does-not-exist' });

    expect(response.statusCode).toBe(404);
    expect(ApiProblemSchema.parse(response.json())).toMatchObject({ code: 'route_not_found' });
  });

  it('logs requests through the injected logger, so one logger serves the whole app', async () => {
    const { app, logs } = await createTestApi({ environment: { IMMERSION_LOG_LEVEL: 'silent' } });

    await app.inject({ method: 'GET', url: '/health' });

    expect(logs.lines).toContainEqual(expect.objectContaining({ level: 'info', msg: 'request completed' }));
  });
});

describe('buildApiApp over the smoke fixture', () => {
  const api = useTestApi({ fixture: 'smoke' });

  it('serves the settings overview contract from canonical files', async () => {
    const response = await api().app.inject({
      method: 'GET',
      url: '/api/settings/overview',
    });
    const overview = SettingsOverviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(overview).toMatchObject({
      profile: {
        userName: 'Тестер',
      },
      sampler: {
        activePresetId: 'default',
        modelBindingCount: 2,
      },
    });
    expect(overview.sampler.modelBindings).toEqual([
      {
        modelName: 'sandbox.gguf',
        presetId: 'default',
      },
      {
        modelName: 'smoke-model',
        presetId: 'smoke-model-preset',
      },
    ]);
    expect(overview.sampler.presets.find((preset) => preset.id === 'default')).toMatchObject({
      maxTokens: 640,
      temperature: 0.72,
      topP: 0.91,
    });
    expect(overview.sampler.presets.find((preset) => preset.id === 'smoke-model-preset')).toMatchObject({
      maxTokens: 777,
      temperature: 0.44,
      topP: 0.82,
    });
  });

  it('serves the providers overview from canonical files with a config for every catalog provider, cloud ones included', async () => {
    const response = await api().app.inject({
      method: 'GET',
      url: '/api/providers/overview',
    });
    const overview = ProvidersOverviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(overview.activeProvider).toBe('custom');
    expect(overview.backendMode).toBe('external');
    expect(overview.providerConfigs.map((config) => config.provider).sort()).toEqual([
      'anthropic',
      'custom',
      'koboldcpp',
      'openai',
    ]);
  });

  it('passes a character card import over the 1 MiB Fastify default body limit to the domain instead of rejecting it with 413', async () => {
    const contentBase64 = 'QUFB'.repeat(700_000);
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/characters/import',
      payload: {
        contentBase64,
        fileName: 'card.png',
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'invalid_character_card',
    });
  });

  it('accepts a body as large as the largest contract payload, so an oversized chat import gets its own 413', async () => {
    const largestContentBase64 = 'A'.repeat(ImportChatCommandSchema.shape.contentBase64.maxLength ?? 0);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/chats/import',
      payload: { contentBase64: largestContentBase64 },
    });

    expect(response.statusCode).toBe(413);
    expect(response.json()).toMatchObject({ code: 'chat_file_too_large' });
  });

  it('serves the runtime overview contract with scanned models', async () => {
    const response = await api().app.inject({
      method: 'GET',
      url: '/api/runtime/overview',
    });
    const overview = RuntimeOverviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(overview.serverConfig.port).toBe(5001);
    expect(overview.serverStatus.status).toBe('idle');
    expect(overview.models.map((model) => model.name)).toEqual(['nested/secondary.gguf', 'sandbox.gguf']);
  });
});
