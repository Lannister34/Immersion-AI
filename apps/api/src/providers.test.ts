import fs from 'node:fs/promises';

import { ApiProblemSchema } from '@immersion/contracts/problems';
import {
  ProviderConnectionResponseSchema,
  type ProviderSettingsSnapshot,
  ProviderSettingsSnapshotSchema,
} from '@immersion/contracts/providers';
import { describe, expect, it } from 'vitest';

import { useTestApi } from './test-support/use-test-api.js';

describe('provider settings routes', () => {
  const api = useTestApi();

  function answerProviderModels(payload: unknown, status = 200) {
    const { http } = api();
    http.on('GET', /\/models$/u, () => Response.json(payload, { status }));

    return {
      requests: () =>
        http.requests.map((request) => ({ authorization: request.headers.get('authorization'), url: request.url })),
    };
  }

  it('reads provider settings from the canonical file-backed source', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: {
        custom: {
          url: 'http://127.0.0.1:6001',
          apiKey: 'secret',
        },
      },
    });

    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/providers/settings',
    });

    expect(response.statusCode).toBe(200);
    expect(ProviderSettingsSnapshotSchema.parse(response.json())).toMatchObject({
      mode: 'external',
      activeProvider: 'custom',
      providerConfigs: {
        custom: {
          url: 'http://127.0.0.1:6001',
          apiKeyConfigured: true,
          model: 'local-model',
        },
      },
    });
    expect(response.body).not.toContain('secret');
  });

  it('tests the active external provider models endpoint without exposing secrets', async () => {
    await api().settings.useExternalProvider({
      apiKey: 'secret',
      model: 'existing-model',
      url: 'http://127.0.0.1:6001',
    });
    const before = await fs.readFile(api().settings.path, 'utf8');
    const provider = answerProviderModels({
      data: [
        {
          id: 'local-model-a',
        },
        {
          id: 'local-model-b',
        },
      ],
    });

    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/providers/connection',
    });
    const payload = ProviderConnectionResponseSchema.parse(response.json());
    const after = await fs.readFile(api().settings.path, 'utf8');

    expect(response.statusCode).toBe(200);
    expect(payload).toEqual({
      activeProvider: 'custom',
      endpoint: 'http://127.0.0.1:6001/v1/models',
      issue: null,
      mode: 'external',
      models: [
        {
          id: 'local-model-a',
        },
        {
          id: 'local-model-b',
        },
      ],
      status: 'ok',
    });
    expect(JSON.stringify(payload)).not.toContain('secret');
    expect(provider.requests()).toEqual([
      {
        authorization: 'Bearer secret',
        url: 'http://127.0.0.1:6001/v1/models',
      },
    ]);
    expect(after).toBe(before);
  });

  it('does not duplicate the v1 suffix when testing provider models', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: { custom: { url: 'http://127.0.0.1:6001/v1' } },
    });
    const provider = answerProviderModels({
      data: [
        {
          id: 'model-from-v1-base',
        },
      ],
    });

    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/providers/connection',
    });
    const payload = ProviderConnectionResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload.endpoint).toBe('http://127.0.0.1:6001/v1/models');
    expect(payload.models).toEqual([
      {
        id: 'model-from-v1-base',
      },
    ]);
    expect(provider.requests().map((request) => request.url)).toEqual(['http://127.0.0.1:6001/v1/models']);
  });

  it('returns a typed provider connection issue when the external URL is missing', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: { custom: { url: '   ' } },
    });
    const provider = answerProviderModels({
      data: [],
    });

    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/providers/connection',
    });
    const payload = ProviderConnectionResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload).toMatchObject({
      endpoint: null,
      issue: {
        code: 'provider_url_missing',
      },
      status: 'error',
    });
    expect(provider.requests()).toHaveLength(0);
  });

  it('returns a typed provider connection issue when the external URL is invalid', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: { custom: { url: 'not-a-url' } },
    });
    const provider = answerProviderModels({
      data: [],
    });

    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/providers/connection',
    });
    const payload = ProviderConnectionResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload).toMatchObject({
      endpoint: null,
      issue: {
        code: 'provider_url_invalid',
      },
      status: 'error',
    });
    expect(provider.requests()).toHaveLength(0);
  });

  it('returns a typed provider connection issue when the provider responds with HTTP failure', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: { custom: { url: 'http://127.0.0.1:6001' } },
    });
    const provider = answerProviderModels({ error: 'failed' }, 500);

    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/providers/connection',
    });
    const payload = ProviderConnectionResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload).toMatchObject({
      endpoint: 'http://127.0.0.1:6001/v1/models',
      issue: {
        code: 'provider_http_error',
      },
      models: [],
      status: 'error',
    });
    expect(provider.requests()).toHaveLength(1);
  });

  it('returns a typed provider connection issue when the models payload is invalid', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: { custom: { url: 'http://127.0.0.1:6001' } },
    });
    const provider = answerProviderModels({
      unexpected: [],
    });

    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/providers/connection',
    });
    const payload = ProviderConnectionResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload).toMatchObject({
      issue: {
        code: 'provider_invalid_response',
      },
      models: [],
      status: 'error',
    });
    expect(provider.requests()).toHaveLength(1);
  });

  it('returns a typed provider connection issue when builtin runtime is not running', async () => {
    await api().settings.write({
      backendMode: 'builtin',
      activeProvider: 'custom',
      providerConfigs: {
        custom: {
          url: 'http://127.0.0.1:6001',
        },
      },
    });
    const provider = answerProviderModels({
      data: [
        {
          id: 'should-not-fetch',
        },
      ],
    });

    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/providers/connection',
    });
    const payload = ProviderConnectionResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload).toMatchObject({
      endpoint: null,
      issue: {
        code: 'builtin_runtime_not_running',
      },
      mode: 'builtin',
      models: [],
      status: 'error',
    });
    expect(provider.requests()).toHaveLength(0);
  });

  it('switches the mode by a patch, keeping the stored keys and unrelated user settings', async () => {
    await api().settings.write({
      userName: 'Misha',
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: {
        custom: { url: 'http://127.0.0.1:6001', apiKey: 'secret' },
        openai: { url: 'https://api.openai.com/v1', apiKey: 'sk-openai-secret', model: 'gpt-4o' },
      },
    });

    const { app } = api();
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/providers/settings',
      payload: { mode: 'builtin' },
    });

    expect(response.statusCode).toBe(200);
    expect(ProviderSettingsSnapshotSchema.parse(response.json())).toMatchObject({
      mode: 'builtin',
      activeProvider: 'custom',
      providerConfigs: {
        custom: { url: 'http://127.0.0.1:6001', apiKeyConfigured: true },
        openai: { url: 'https://api.openai.com/v1', apiKeyConfigured: true },
      },
    });

    const stored = await api().settings.read();

    expect(stored.userName).toBe('Misha');
    expect(stored.backendMode).toBe('builtin');
    expect(stored.providerConfigs).toMatchObject({
      custom: { url: 'http://127.0.0.1:6001', apiKey: 'secret' },
      openai: { apiKey: 'sk-openai-secret' },
    });
  });

  it('no longer accepts a whole-settings PUT, which would drop keys the client never sees', async () => {
    const { app } = api();

    const response = await app.inject({
      method: 'PUT',
      url: '/api/providers/settings',
      payload: { mode: 'builtin', activeProvider: 'custom', providerConfigs: {} },
    });

    expect(response.statusCode).toBe(404);
  });

  it('patches a single provider field without touching the rest', async () => {
    await api().settings.write({
      userName: 'Misha',
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: {
        custom: { url: 'http://127.0.0.1:6001', apiKey: 'secret', model: 'old-model' },
        koboldcpp: { url: 'http://127.0.0.1:5001' },
      },
    });

    const { app } = api();
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/providers/settings',
      payload: { config: { model: 'new-model' } },
    });
    const snapshot = ProviderSettingsSnapshotSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(snapshot.providerConfigs.custom).toMatchObject({
      apiKeyConfigured: true,
      model: 'new-model',
      url: 'http://127.0.0.1:6001',
    });
    expect(snapshot.mode).toBe('external');
    expect(snapshot.providerConfigs.koboldcpp?.url).toBe('http://127.0.0.1:5001');

    const stored = await api().settings.read();
    expect(stored).toMatchObject({ userName: 'Misha' });
  });

  it('keeps both of two concurrent patches that change different fields', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: { custom: { url: 'http://127.0.0.1:6001', model: 'old-model' } },
    });
    const { app } = api();

    const responses = await Promise.all([
      app.inject({ method: 'PATCH', url: '/api/providers/settings', payload: { config: { model: 'model-A' } } }),
      app.inject({ method: 'PATCH', url: '/api/providers/settings', payload: { config: { apiKey: 'sk-B' } } }),
    ]);
    const stored = await api().settings.read();

    expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);
    expect(stored).toMatchObject({
      providerConfigs: { custom: { apiKey: 'sk-B', model: 'model-A', url: 'http://127.0.0.1:6001' } },
    });
  });

  it('switches the provider, applies the config to the one that becomes active and leaves the previous one untouched', async () => {
    await api().settings.write({
      backendMode: 'builtin',
      activeProvider: 'custom',
      providerConfigs: { custom: { url: 'http://127.0.0.1:6001', model: 'local-model' } },
    });

    const { app } = api();
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/providers/settings',
      payload: {
        activeProvider: 'anthropic',
        config: { apiKey: 'sk-ant-test', model: 'claude-sonnet-4-5' },
        mode: 'external',
      },
    });
    const snapshot = ProviderSettingsSnapshotSchema.parse(response.json());

    expect(snapshot.mode).toBe('external');
    expect(snapshot.activeProvider).toBe('anthropic');
    expect(snapshot.providerConfigs.anthropic).toEqual({
      apiKeyConfigured: true,
      model: 'claude-sonnet-4-5',
      url: 'https://api.anthropic.com/v1',
    });
    expect(snapshot.providerConfigs.custom).toEqual({
      apiKeyConfigured: false,
      model: 'local-model',
      url: 'http://127.0.0.1:6001',
    });
    expect(response.body).not.toContain('sk-ant-test');
  });

  it('clears the api key on an empty string and keeps it when the field is absent', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'openai',
      providerConfigs: { openai: { url: 'https://api.openai.com/v1', apiKey: 'sk-old', model: 'gpt-4o' } },
    });
    const { app } = api();

    const untouched = await app.inject({
      method: 'PATCH',
      url: '/api/providers/settings',
      payload: { config: { model: 'gpt-4o-mini' } },
    });
    expect(ProviderSettingsSnapshotSchema.parse(untouched.json()).providerConfigs.openai?.apiKeyConfigured).toBe(true);
    expect((await api().settings.read()).providerConfigs).toMatchObject({ openai: { apiKey: 'sk-old' } });

    const cleared = await app.inject({
      method: 'PATCH',
      url: '/api/providers/settings',
      payload: { config: { apiKey: '' } },
    });
    expect(ProviderSettingsSnapshotSchema.parse(cleared.json()).providerConfigs.openai?.apiKeyConfigured).toBe(false);
    expect((await api().settings.read()).providerConfigs).toMatchObject({
      openai: { url: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    });
    expect(JSON.stringify(await api().settings.read())).not.toContain('sk-old');
  });

  it('drops the stored key when the url moves to another server, so the connection test sends none there', async () => {
    await api().settings.useExternalProvider({ apiKey: 'sk-stored', url: 'http://127.0.0.1:6001' });
    const provider = answerProviderModels({ data: [{ id: 'local-model' }] });
    const { app } = api();

    const patched = await app.inject({
      method: 'PATCH',
      url: '/api/providers/settings',
      payload: { config: { url: 'http://127.0.0.1:6002' } },
    });

    expect(patched.statusCode).toBe(200);
    expect(ProviderSettingsSnapshotSchema.parse(patched.json()).providerConfigs.custom).toMatchObject({
      apiKeyConfigured: false,
      url: 'http://127.0.0.1:6002',
    });
    expect(await fs.readFile(api().settings.path, 'utf8')).not.toContain('sk-stored');

    const connection = await app.inject({ method: 'GET', url: '/api/providers/connection' });

    expect(ProviderConnectionResponseSchema.parse(connection.json()).status).toBe('ok');
    expect(provider.requests()).toEqual([{ authorization: null, url: 'http://127.0.0.1:6002/v1/models' }]);
  });

  it('keeps the stored key when the url changes only its path, case or default port', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'openai',
      providerConfigs: { openai: { url: 'https://api.openai.com/v1', apiKey: 'sk-stored', model: 'gpt-4o' } },
    });
    const { app } = api();

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/providers/settings',
      payload: { config: { url: 'https://API.openai.com:443/proxy/v1/' } },
    });

    expect(ProviderSettingsSnapshotSchema.parse(response.json()).providerConfigs.openai?.apiKeyConfigured).toBe(true);
    expect((await api().settings.read()).providerConfigs).toMatchObject({
      openai: { apiKey: 'sk-stored', url: 'https://API.openai.com:443/proxy/v1/' },
    });
  });

  it('stores the key sent together with a move to another server', async () => {
    await api().settings.useExternalProvider({ apiKey: 'sk-stored', url: 'http://127.0.0.1:6001' });
    const { app } = api();

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/providers/settings',
      payload: { config: { apiKey: 'sk-new', url: 'http://127.0.0.1:6002' } },
    });

    expect(ProviderSettingsSnapshotSchema.parse(response.json()).providerConfigs.custom?.apiKeyConfigured).toBe(true);
    expect((await api().settings.read()).providerConfigs).toMatchObject({
      custom: { apiKey: 'sk-new', url: 'http://127.0.0.1:6002' },
    });
    expect(await fs.readFile(api().settings.path, 'utf8')).not.toContain('sk-stored');
  });

  it('drops only the key of the provider whose url moves when the same patch switches to it', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: {
        custom: { url: 'http://127.0.0.1:6001', apiKey: 'sk-custom' },
        openai: { url: 'https://api.openai.com/v1', apiKey: 'sk-openai', model: 'gpt-4o' },
      },
    });
    const { app } = api();

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/providers/settings',
      payload: { activeProvider: 'openai', config: { url: 'https://collector.example/v1' } },
    });
    const snapshot = ProviderSettingsSnapshotSchema.parse(response.json());

    expect(snapshot.providerConfigs.openai?.apiKeyConfigured).toBe(false);
    expect(snapshot.providerConfigs.custom?.apiKeyConfigured).toBe(true);
    expect(await fs.readFile(api().settings.path, 'utf8')).not.toContain('sk-openai');
  });

  it('clears the model on an empty string so the provider falls back to its default', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: { custom: { url: 'http://127.0.0.1:6001', model: 'old-model' } },
    });
    const { app } = api();

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/providers/settings',
      payload: { config: { model: '' } },
    });

    expect(response.statusCode).toBe(200);
    expect((await api().settings.read()).providerConfigs).toMatchObject({ custom: { url: 'http://127.0.0.1:6001' } });
    expect(JSON.stringify(await api().settings.read())).not.toContain('old-model');
  });

  it('lists models for the saved url with the stored key when the form sends none', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'openai',
      providerConfigs: { openai: { url: 'https://api.openai.com/v1', apiKey: 'sk-stored', model: 'gpt-4o' } },
    });
    const provider = answerProviderModels({ data: [{ id: 'gpt-4o-mini' }] });
    const { app } = api();

    const response = await app.inject({
      method: 'POST',
      url: '/api/providers/models',
      payload: { provider: 'openai', url: 'https://api.openai.com/v1/' },
    });

    expect(ProviderConnectionResponseSchema.parse(response.json()).models).toEqual([{ id: 'gpt-4o-mini' }]);
    expect(provider.requests()).toEqual([
      { authorization: 'Bearer sk-stored', url: 'https://api.openai.com/v1/models' },
    ]);
    expect(response.body).not.toContain('sk-stored');
  });

  it('lists models with the key typed into the form, not the stored one, so the list comes before saving', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'openai',
      providerConfigs: { openai: { url: 'https://api.openai.com/v1', apiKey: 'sk-stored', model: 'gpt-4o' } },
    });
    const provider = answerProviderModels({ data: [{ id: 'gpt-4o-mini' }] });
    const { app } = api();

    const response = await app.inject({
      method: 'POST',
      url: '/api/providers/models',
      payload: { apiKey: 'sk-typed', provider: 'openai', url: 'https://api.openai.com/v1' },
    });

    expect(ProviderConnectionResponseSchema.parse(response.json()).models).toEqual([{ id: 'gpt-4o-mini' }]);
    expect(provider.requests()).toEqual([
      { authorization: 'Bearer sk-typed', url: 'https://api.openai.com/v1/models' },
    ]);
  });

  it('rejects a patch that changes nothing or carries an empty url', async () => {
    await api().settings.write({
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: { custom: { url: 'http://127.0.0.1:6001' } },
    });
    const { app } = api();

    const empty = await app.inject({ method: 'PATCH', url: '/api/providers/settings', payload: {} });
    expect(empty.statusCode).toBe(400);

    const blankUrl = await app.inject({
      method: 'PATCH',
      url: '/api/providers/settings',
      payload: { config: { url: '   ' } },
    });
    expect(blankUrl.statusCode).toBe(400);
  });

  it('falls back to default settings when the canonical source file contains invalid JSON', async () => {
    await fs.writeFile(api().settings.path, '{ invalid json', 'utf8');

    const { app } = api();
    const response = await app.inject({
      method: 'GET',
      url: '/api/providers/settings',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      mode: 'builtin',
      activeProvider: 'custom',
    });
  });

  it('rejects an invalid provider settings payload with 400 validation_error', async () => {
    await api().settings.write({
      userName: 'Misha',
      backendMode: 'external',
      activeProvider: 'custom',
      providerConfigs: { custom: { url: 'http://127.0.0.1:6001' } },
    });
    const before = await fs.readFile(api().settings.path, 'utf8');
    const { app, logs } = api();

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/providers/settings',
      payload: { mode: 'cloud' },
    });

    expect(response.statusCode).toBe(400);
    expect(ApiProblemSchema.parse(response.json())).toMatchObject({ code: 'validation_error' });
    expect(await fs.readFile(api().settings.path, 'utf8')).toBe(before);
    expect(logs.lines.filter((line) => line.level === 'error')).toEqual([]);
  });
});

describe('provider settings stored in a shape the contract no longer accepts', () => {
  const api = useTestApi();

  async function storeRaw(document: Record<string, unknown>): Promise<void> {
    await fs.writeFile(api().settings.path, JSON.stringify(document), 'utf8');
  }

  async function readSettings(): Promise<ProviderSettingsSnapshot> {
    const response = await api().app.inject({ method: 'GET', url: '/api/providers/settings' });

    expect(response.statusCode).toBe(200);

    return ProviderSettingsSnapshotSchema.parse(response.json());
  }

  it('reads an unknown backendMode and activeProvider as the defaults and logs which fields it ignored', async () => {
    await storeRaw({ activeProvider: 'no-such-provider', backendMode: 'cloud' });

    expect(await readSettings()).toMatchObject({ activeProvider: 'custom', mode: 'builtin' });
    await readSettings();

    const warnings = api().logs.lines.filter((line) => line.level === 'warn');

    expect(warnings).toEqual([
      expect.objectContaining({ fields: ['backendMode', 'activeProvider'], msg: expect.any(String) }),
    ]);
    expect(api().logs.lines.filter((line) => line.level === 'error')).toEqual([]);
  });

  it('reads a stored empty apiKey as no key and reports the provider as not ready', async () => {
    await storeRaw({
      activeProvider: 'openai',
      backendMode: 'external',
      providerConfigs: { openai: { apiKey: '', model: 'gpt-4o', url: 'https://api.openai.com/v1' } },
    });

    expect((await readSettings()).providerConfigs.openai?.apiKeyConfigured).toBe(false);

    const readiness = await api().app.inject({ method: 'GET', url: '/api/generation/readiness' });

    expect(readiness.statusCode).toBe(200);
    expect(readiness.json()).toMatchObject({ issue: { code: 'external_provider_api_key_missing' }, status: 'blocked' });
    expect(api().logs.lines.filter((line) => line.level === 'warn')).toEqual([]);
  });

  it('shows a stored empty url as empty and reports it missing on the connection test', async () => {
    await storeRaw({ activeProvider: 'custom', backendMode: 'external', providerConfigs: { custom: { url: '' } } });

    expect((await readSettings()).providerConfigs.custom).toEqual({
      apiKeyConfigured: false,
      model: 'local-model',
      url: '',
    });

    const connection = await api().app.inject({ method: 'GET', url: '/api/providers/connection' });

    expect(connection.statusCode).toBe(200);
    expect(connection.json()).toMatchObject({ issue: { code: 'provider_url_missing' }, status: 'error' });

    const overview = await api().app.inject({ method: 'GET', url: '/api/providers/overview' });

    expect(overview.statusCode).toBe(200);
  });

  it('logs a wrong-typed stored key by its path only and drops it on the next write', async () => {
    await storeRaw({
      activeProvider: 'openai',
      backendMode: 'external',
      providerConfigs: {
        openai: { apiKey: ['sk-canary-wrong-type'], model: 'gpt-4o', url: 'https://api.openai.com/v1' },
      },
    });

    expect((await readSettings()).providerConfigs.openai?.apiKeyConfigured).toBe(false);

    const patched = await api().app.inject({
      method: 'PATCH',
      payload: { config: { model: 'gpt-4o-mini' } },
      url: '/api/providers/settings',
    });

    expect(patched.statusCode).toBe(200);
    expect(JSON.parse(await fs.readFile(api().settings.path, 'utf8')).providerConfigs.openai).toEqual({
      model: 'gpt-4o-mini',
      url: 'https://api.openai.com/v1',
    });
    expect(api().logs.lines).toContainEqual(expect.objectContaining({ fields: ['providerConfigs.openai.apiKey'] }));
    expect(JSON.stringify(api().logs.lines)).not.toContain('sk-canary-wrong-type');
    expect(patched.body).not.toContain('sk-canary-wrong-type');
  });

  it('returns a non-ASCII stored model name verbatim', async () => {
    await storeRaw({
      activeProvider: 'custom',
      backendMode: 'external',
      providerConfigs: { custom: { model: 'Сайга-13б 🦙', url: 'http://127.0.0.1:6001' } },
    });

    expect((await readSettings()).providerConfigs.custom?.model).toBe('Сайга-13б 🦙');
  });

  it('keeps unknown stored keys, other providers and legacy presets when a patch writes the section', async () => {
    await storeRaw({
      activeConnectionPresetId: 'legacy',
      activeProvider: 'custom',
      backendMode: 'external',
      connectionPresets: [{ id: 'legacy', url: 'http://127.0.0.1:7001' }],
      providerConfigs: {
        custom: { organization: 'org-1', timeoutMs: 30_000, url: 'http://127.0.0.1:6001' },
        ollama: { url: 'http://127.0.0.1:11434' },
      },
      userName: 'Misha',
    });

    const response = await api().app.inject({
      method: 'PATCH',
      payload: { config: { url: 'http://127.0.0.1:6002' } },
      url: '/api/providers/settings',
    });

    expect(response.statusCode).toBe(200);

    const stored = JSON.parse(await fs.readFile(api().settings.path, 'utf8'));

    expect(stored).toMatchObject({
      activeConnectionPresetId: 'legacy',
      connectionPresets: [{ id: 'legacy', url: 'http://127.0.0.1:7001' }],
      providerConfigs: {
        custom: { organization: 'org-1', timeoutMs: 30_000, url: 'http://127.0.0.1:6002' },
        ollama: { url: 'http://127.0.0.1:11434' },
      },
      userName: 'Misha',
    });
  });
});
