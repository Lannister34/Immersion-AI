import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createHttpStub } from '../../../test-support/http-stub.js';
import { createInMemoryUserSettings } from '../../../test-support/in-memory-user-settings.js';
import type { UserSettingsRecord } from '../../settings/index.js';
import { ProviderSettingsRepository } from '../infrastructure/provider-settings-repository.js';
import type { RuntimeEndpointPort } from './runtime-endpoint-port.js';
import { testProviderConnection } from './test-provider-connection.js';

const RUNNING_BUILTIN: RuntimeEndpointPort = {
  getRunningEndpoint: () =>
    Promise.resolve({
      baseUrl: 'http://127.0.0.1:5001',
      contextSize: null,
      model: 'qwen3-8b.gguf',
      visionProjectorPath: null,
    }),
};

const NOTHING_RUNNING: RuntimeEndpointPort = { getRunningEndpoint: () => Promise.resolve(null) };

function providerSettingsOf(stored: UserSettingsRecord): ProviderSettingsRepository {
  return new ProviderSettingsRepository({
    document: createInMemoryUserSettings(stored),
    logger: createCapturingLogger().logger,
  });
}

describe('testProviderConnection', () => {
  it('asks the running builtin server for its models through the injected HTTP port', async () => {
    const http = createHttpStub();
    http.on('GET', 'http://127.0.0.1:5001/v1/models', () => Response.json({ data: [{ id: 'qwen3-8b' }] }));

    const response = await testProviderConnection({
      httpFetch: http.fetch,
      providerSettings: providerSettingsOf({ backendMode: 'builtin' }),
      runtimeEndpoint: RUNNING_BUILTIN,
    });

    expect(http.requestLines()).toEqual(['GET http://127.0.0.1:5001/v1/models']);
    expect(response).toMatchObject({ mode: 'builtin', models: [{ id: 'qwen3-8b' }], status: 'ok' });
  });

  it('sends no key to the builtin server, although the active external provider has one stored', async () => {
    const http = createHttpStub();
    http.on('GET', 'http://127.0.0.1:5001/v1/models', () => Response.json({ data: [] }));

    await testProviderConnection({
      httpFetch: http.fetch,
      providerSettings: providerSettingsOf({
        activeProvider: 'anthropic',
        backendMode: 'builtin',
        providerConfigs: { anthropic: { apiKey: 'sk-ant-stored', url: 'https://api.anthropic.com/v1' } },
      }),
      runtimeEndpoint: RUNNING_BUILTIN,
    });

    expect(http.requests.map(({ headers }) => Object.fromEntries(headers))).toEqual([{ accept: 'application/json' }]);
  });

  it('asks the configured external provider through the injected HTTP port with the stored key', async () => {
    const http = createHttpStub();
    http.on('GET', 'http://127.0.0.1:6001/v1/models', () => Response.json({ data: [{ id: 'local-model' }] }));

    const response = await testProviderConnection({
      httpFetch: http.fetch,
      providerSettings: providerSettingsOf({
        activeProvider: 'custom',
        backendMode: 'external',
        providerConfigs: { custom: { apiKey: 'sk-local-test', url: 'http://127.0.0.1:6001' } },
      }),
      runtimeEndpoint: NOTHING_RUNNING,
    });

    expect(http.requestLines()).toEqual(['GET http://127.0.0.1:6001/v1/models']);
    expect(http.requests[0]?.headers.get('Authorization')).toBe('Bearer sk-local-test');
    expect(response).toMatchObject({ mode: 'external', models: [{ id: 'local-model' }], status: 'ok' });
  });

  it('reports a stored key no header can carry as missing, naming the models endpoint it would have asked', async () => {
    const http = createHttpStub();

    const response = await testProviderConnection({
      httpFetch: http.fetch,
      providerSettings: providerSettingsOf({
        activeProvider: 'openai',
        backendMode: 'external',
        providerConfigs: { openai: { apiKey: 'sk-canary\nbreak', url: 'https://api.openai.com/' } },
      }),
      runtimeEndpoint: NOTHING_RUNNING,
    });

    expect(http.requests).toEqual([]);
    expect(response).toMatchObject({
      endpoint: 'https://api.openai.com/v1/models',
      issue: { code: 'provider_api_key_missing' },
      models: [],
      status: 'error',
    });
    expect(JSON.stringify(response)).not.toContain('sk-canary');
  });

  it('sends the login of a stored URL and names the endpoint without it', async () => {
    const http = createHttpStub();
    http.on('GET', /\/models$/u, () => Response.json({ data: [{ id: 'local-model' }] }));

    const response = await testProviderConnection({
      httpFetch: http.fetch,
      providerSettings: providerSettingsOf({
        activeProvider: 'custom',
        backendMode: 'external',
        providerConfigs: { custom: { url: 'http://writer:hunter2@127.0.0.1:6001/proxy' } },
      }),
      runtimeEndpoint: NOTHING_RUNNING,
    });

    expect(http.requestLines()).toEqual(['GET http://writer:hunter2@127.0.0.1:6001/proxy/v1/models']);
    expect(response).toMatchObject({ endpoint: 'http://127.0.0.1:6001/proxy/v1/models', status: 'ok' });
  });

  it('reports a provider the HTTP port cannot reach as provider_unreachable', async () => {
    const http = createHttpStub();

    const response = await testProviderConnection({
      httpFetch: http.fetch,
      providerSettings: providerSettingsOf({
        activeProvider: 'custom',
        backendMode: 'external',
        providerConfigs: { custom: { url: 'http://127.0.0.1:6001' } },
      }),
      runtimeEndpoint: NOTHING_RUNNING,
    });

    expect(http.requestLines()).toEqual(['GET http://127.0.0.1:6001/v1/models']);
    expect(response).toMatchObject({ issue: { code: 'provider_unreachable' }, models: [], status: 'error' });
  });
});
