import fs from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { textBytes, UTF8_BYTE_ORDER_MARK } from './test-support/text-bytes.js';
import { useTestApi } from './test-support/use-test-api.js';

const PROFILE_COMMAND = {
  userName: 'Новое имя',
  userPersona: '',
  systemPromptTemplate: '',
  responseLanguage: 'ru',
  streamingEnabled: true,
  thinkingEnabled: false,
  messageFormatting: { actionsItalic: true, quotesHighlighted: false },
} as const;

const SETTINGS_WRITES = [
  { method: 'PUT', url: '/api/settings/profile', payload: PROFILE_COMMAND },
  {
    method: 'PATCH',
    url: '/api/providers/settings',
    payload: { mode: 'external', activeProvider: 'custom', config: { url: 'http://127.0.0.1:9999' } },
  },
  { method: 'PUT', url: '/api/runtime/config', payload: { port: 5010 } },
] as const;

describe('user-settings.json writes', () => {
  const api = useTestApi();

  it('persists concurrent mutations from different modules without losing updates', async () => {
    const { app, settings } = api();
    await settings.write({ userName: 'Misha' });

    const [runtimeResponse, providersResponse] = await Promise.all([
      app.inject({
        method: 'PUT',
        url: '/api/runtime/config',
        payload: {
          modelsDirs: ['models'],
          port: 5010,
          gpuLayers: 12,
          contextSize: 16384,
          flashAttention: true,
          threads: 4,
        },
      }),
      app.inject({
        method: 'PATCH',
        url: '/api/providers/settings',
        payload: {
          mode: 'external',
          activeProvider: 'custom',
          config: { url: 'http://127.0.0.1:9999', model: 'concurrent-model' },
        },
      }),
    ]);

    expect(runtimeResponse.statusCode).toBe(200);
    expect(providersResponse.statusCode).toBe(200);

    const stored = await settings.read();

    expect(stored.userName).toBe('Misha');
    expect(stored.llmServerConfig).toMatchObject({ port: 5010, gpuLayers: 12 });
    expect(stored.backendMode).toBe('external');
    expect(stored.providerConfigs).toMatchObject({
      custom: { url: 'http://127.0.0.1:9999', model: 'concurrent-model' },
    });
  });

  it('serializes overlapping settings-module mutations', async () => {
    const { app, settings } = api();

    const createResponses = await Promise.all(
      ['Preset A', 'Preset B', 'Preset C'].map((name) =>
        app.inject({
          method: 'POST',
          url: '/api/settings/sampler/presets',
          payload: {
            name,
            contextTrimStrategy: 'trim_middle',
            maxContextLength: 8192,
            maxTokens: 512,
            minP: 0.02,
            presencePenalty: 0,
            repeatPenalty: 1.05,
            repeatPenaltyRange: 2048,
            temperature: 0.9,
            topK: 0,
            topP: 1,
          },
        }),
      ),
    );

    expect(createResponses.map((response) => response.statusCode)).toEqual([201, 201, 201]);

    const stored = await settings.read();
    const names = (stored.samplerPresets ?? []).map((preset) => preset.name).sort();

    expect(names).toEqual(['Default', 'Preset A', 'Preset B', 'Preset C']);
  });

  it('degrades to defaults instead of failing when user-settings.json is malformed', async () => {
    const { app, settings } = api();
    await fs.writeFile(settings.path, '{ "userName": "Misha", "trunca', 'utf8');

    const settingsResponse = await app.inject({ method: 'GET', url: '/api/settings/overview' });
    expect(settingsResponse.statusCode).toBe(200);
    expect(settingsResponse.json()).toMatchObject({
      profile: { userName: 'User' },
    });

    const runtimeResponse = await app.inject({ method: 'GET', url: '/api/runtime/overview' });
    expect(runtimeResponse.statusCode).toBe(200);

    const readinessResponse = await app.inject({ method: 'GET', url: '/api/generation/readiness' });
    expect(readinessResponse.statusCode).toBe(200);
  });

  it.each(
    SETTINGS_WRITES,
  )('answers 409 user_settings_unreadable to $method $url over a malformed file and leaves it byte-identical', async (write) => {
    const { app, settings } = api();
    await settings.writeRaw(textBytes('{ "userName": "Миша", "trunc'));
    const before = await fs.readFile(settings.path);

    const response = await app.inject(write);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'user_settings_unreadable' });
    expect(response.json<{ message: string }>().message).toMatch(/user-settings\.json/);
    expect(await fs.readFile(settings.path)).toEqual(before);
  });

  it('answers 503 user_settings_unavailable when the settings path cannot be read', async () => {
    const { app, settings } = api();
    await fs.mkdir(settings.path, { recursive: true });

    const response = await app.inject({ method: 'PUT', url: '/api/settings/profile', payload: PROFILE_COMMAND });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ code: 'user_settings_unavailable' });
    expect((await fs.stat(settings.path)).isDirectory()).toBe(true);
  });

  it('shows the stored profile of a BOM-prefixed file in the overview', async () => {
    const { app, settings } = api();
    await settings.writeRaw(textBytes(UTF8_BYTE_ORDER_MARK, '{"userName":"Миша"}'));

    const response = await app.inject({ method: 'GET', url: '/api/settings/overview' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ profile: { userName: 'Миша' } });
  });

  it('keeps keys no module owns when a settings write rewrites the file', async () => {
    const { app, settings } = api();
    await settings.writeRaw(textBytes(JSON.stringify({ userName: 'Миша', futureModule: { flag: true } })));

    const response = await app.inject({ method: 'PUT', url: '/api/settings/profile', payload: PROFILE_COMMAND });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(await fs.readFile(settings.path, 'utf8'))).toMatchObject({
      futureModule: { flag: true },
      userName: 'Новое имя',
    });
  });
});
