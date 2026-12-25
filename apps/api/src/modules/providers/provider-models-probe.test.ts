import type { ProviderType } from '@immersion/contracts/providers';
import { describe, expect, it } from 'vitest';

import { globalHttpFetch } from '../../platform/outbound-http/global-http-fetch.js';
import { createHttpStub } from '../../test-support/http-stub.js';
import { startRedirectingServers } from '../../test-support/redirecting-servers.js';
import { probeProviderModels } from './application/probe-provider-models.js';
import { createDefaultProviderSettings, type ProviderConnectionConfigs } from './domain/provider-settings.js';

function storedProviderSettings(providerConfigs: Partial<ProviderConnectionConfigs> = {}) {
  const defaults = createDefaultProviderSettings();

  return { read: () => ({ ...defaults, providerConfigs: { ...defaults.providerConfigs, ...providerConfigs } }) };
}

describe('probeProviderModels', () => {
  it('lists Anthropic models from the same /v1/models data list, authenticating with x-api-key and the version header', async () => {
    const http = createHttpStub();
    http.on('GET', 'https://api.anthropic.com/v1/models', () => Response.json({ data: [{ id: 'claude-sonnet-4-5' }] }));

    const response = await probeProviderModels(
      { apiKey: 'sk-ant-test', provider: 'anthropic', url: 'https://api.anthropic.com/v1' },
      { httpFetch: http.fetch, providerSettings: storedProviderSettings() },
    );

    expect(http.requestLines()).toEqual(['GET https://api.anthropic.com/v1/models']);
    expect(http.requests[0]?.headers.get('x-api-key')).toBe('sk-ant-test');
    expect(http.requests[0]?.headers.get('anthropic-version')).toBe('2023-06-01');
    expect(response.models).toEqual([{ id: 'claude-sonnet-4-5' }]);
  });

  it('authenticates OpenAI with a bearer token', async () => {
    const http = createHttpStub();
    http.on('GET', 'https://api.openai.com/v1/models', () => Response.json({ data: [{ id: 'gpt-4o' }] }));

    await probeProviderModels(
      { apiKey: 'sk-test', provider: 'openai', url: 'https://api.openai.com' },
      { httpFetch: http.fetch, providerSettings: storedProviderSettings() },
    );

    expect(http.requestLines()).toEqual(['GET https://api.openai.com/v1/models']);
    expect(http.requests[0]?.headers.get('Authorization')).toBe('Bearer sk-test');
  });

  it('does not call a cloud provider without a key', async () => {
    const http = createHttpStub();

    const response = await probeProviderModels(
      { provider: 'openai', url: 'https://api.openai.com/v1' },
      { httpFetch: http.fetch, providerSettings: storedProviderSettings() },
    );

    expect(http.requests).toEqual([]);
    expect(response.issue?.code).toBe('provider_api_key_missing');
  });

  it('rejects a relative URL before touching the network', async () => {
    const http = createHttpStub();

    const response = await probeProviderModels(
      { provider: 'custom', url: '/v1' },
      { httpFetch: http.fetch, providerSettings: storedProviderSettings() },
    );

    expect(http.requests).toEqual([]);
    expect(response.issue?.code).toBe('provider_url_invalid');
  });

  it('calls a URL of spaces missing, as the connection test does, not invalid', async () => {
    const http = createHttpStub();

    const response = await probeProviderModels(
      { provider: 'custom', url: '   ' },
      { httpFetch: http.fetch, providerSettings: storedProviderSettings() },
    );

    expect(http.requests).toEqual([]);
    expect(response).toMatchObject({
      endpoint: null,
      issue: { code: 'provider_url_missing', message: 'URL внешнего API не настроен.' },
    });
  });

  it('probes the saved url with the stored key when no key is sent', async () => {
    const http = createHttpStub();
    http.on('GET', 'https://api.openai.com/v1/models', () => Response.json({ data: [{ id: 'gpt-4o' }] }));

    await probeProviderModels(
      { provider: 'openai', url: 'https://api.openai.com/v1' },
      {
        httpFetch: http.fetch,
        providerSettings: storedProviderSettings({
          openai: { apiKey: 'sk-stored', model: null, url: 'https://api.openai.com' },
        }),
      },
    );

    expect(http.requests[0]?.headers.get('Authorization')).toBe('Bearer sk-stored');
  });

  it('never sends the stored key to an origin other than the saved one', async () => {
    const http = createHttpStub();
    http.on('GET', 'http://192.168.1.50:5001/v1/models', () => Response.json({ data: [{ id: 'local' }] }));

    await probeProviderModels(
      { provider: 'custom', url: 'http://192.168.1.50:5001' },
      {
        httpFetch: http.fetch,
        providerSettings: storedProviderSettings({
          custom: { apiKey: 'sk-stored', model: null, url: 'http://127.0.0.1:5001' },
        }),
      },
    );

    expect(http.requestLines()).toEqual(['GET http://192.168.1.50:5001/v1/models']);
    expect(http.requests[0]?.headers.get('Authorization')).toBeNull();
  });

  it('probes with no key when an empty key is sent, even for the saved origin', async () => {
    const http = createHttpStub();
    http.on('GET', 'http://127.0.0.1:5001/v1/models', () => Response.json({ data: [{ id: 'local' }] }));

    await probeProviderModels(
      { apiKey: '', provider: 'custom', url: 'http://127.0.0.1:5001' },
      {
        httpFetch: http.fetch,
        providerSettings: storedProviderSettings({
          custom: { apiKey: 'sk-stored', model: null, url: 'http://127.0.0.1:5001' },
        }),
      },
    );

    expect(http.requests[0]?.headers.get('Authorization')).toBeNull();
  });

  it('answers an unreachable provider with a fixed message, never the transport error text', async () => {
    const response = await probeProviderModels(
      { apiKey: 'sk-typed-secret', provider: 'custom', url: 'http://127.0.0.1:6001' },
      {
        httpFetch: () => Promise.reject(new TypeError('Headers.append: "Bearer sk-typed-secret" is invalid')),
        providerSettings: storedProviderSettings(),
      },
    );

    expect(response.issue).toEqual({ code: 'provider_unreachable', message: 'Провайдер недоступен.' });
    expect(JSON.stringify(response)).not.toContain('sk-typed-secret');
  });

  it('sends the login of a typed URL and names the endpoint without it', async () => {
    const http = createHttpStub();
    http.on('GET', /\/models$/u, () => Response.json({ data: [{ id: 'local' }] }));

    const response = await probeProviderModels(
      { provider: 'custom', url: 'http://writer:hunter2@127.0.0.1:6001' },
      { httpFetch: http.fetch, providerSettings: storedProviderSettings() },
    );

    expect(http.requestLines()).toEqual(['GET http://writer:hunter2@127.0.0.1:6001/v1/models']);
    expect(response).toMatchObject({ endpoint: 'http://127.0.0.1:6001/v1/models', status: 'ok' });
  });

  it('answers a URL with a login as unreachable, since fetch refuses to send it and quotes it in its error', async () => {
    const url = 'http://writer:hunter2@127.0.0.1:6001';
    expect(String(await globalHttpFetch(url, {}).catch((error: unknown) => error))).toContain('hunter2');

    const response = await probeProviderModels(
      { provider: 'custom', url },
      { httpFetch: globalHttpFetch, providerSettings: storedProviderSettings() },
    );

    expect(response).toMatchObject({
      endpoint: 'http://127.0.0.1:6001/v1/models',
      issue: { code: 'provider_unreachable', message: 'Провайдер недоступен.' },
    });
  });

  it.each([
    'ECONNREFUSED',
    'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION',
  ])('names the network error code %s of an unreachable provider', async (code) => {
    const refused = new TypeError('fetch failed', { cause: Object.assign(new Error('connect'), { code }) });

    const response = await probeProviderModels(
      { provider: 'custom', url: 'http://127.0.0.1:6001' },
      { httpFetch: () => Promise.reject(refused), providerSettings: storedProviderSettings() },
    );

    expect(response.issue?.message).toBe(`Провайдер недоступен (${code}).`);
  });

  it.each<ProviderType>([
    'anthropic',
    'openai',
    'custom',
    'koboldcpp',
  ])('refuses a redirect from the saved %s origin, so the stored key never reaches the redirect target', async (provider) => {
    const servers = await startRedirectingServers();

    const response = await probeProviderModels(
      { provider, url: `${servers.redirectingOrigin}/v1` },
      {
        httpFetch: globalHttpFetch,
        providerSettings: storedProviderSettings({
          [provider]: { apiKey: 'sk-canary-stored', model: null, url: `${servers.redirectingOrigin}/v1` },
        }),
      },
    );

    expect(response.issue).toEqual({
      code: 'provider_http_error',
      message: expect.stringContaining(`HTTP 307 на ${servers.collectorOrigin}/v1/models`),
    });
    const keyHeaders = servers.redirected.map(
      (request) => request.headers['x-api-key'] ?? request.headers.authorization,
    );
    expect(keyHeaders).toEqual([provider === 'anthropic' ? 'sk-canary-stored' : 'Bearer sk-canary-stored']);
    expect(servers.collected).toEqual([]);
  });
});
