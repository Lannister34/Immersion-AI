import type { ProviderType } from '@immersion/contracts/providers';
import { describe, expect, it } from 'vitest';

import {
  createDefaultProviderSettings,
  type ProviderConnectionConfig,
  type ProviderSettings,
  withProviderConfig,
} from './provider-settings.js';
import { resolveActiveProviderStatus, resolveProviderTarget } from './provider-usability.js';

const SERVER = { baseUrl: 'http://127.0.0.1:5001', contextSize: 8192, model: '  Гемма-27B.gguf ' };

function externalSettings(provider: ProviderType, config: Partial<ProviderConnectionConfig>): ProviderSettings {
  const settings: ProviderSettings = {
    ...createDefaultProviderSettings(),
    activeProvider: provider,
    mode: 'external',
  };

  return withProviderConfig(settings, provider, { ...settings.providerConfigs[provider], ...config });
}

function externalUsability(provider: ProviderType, config: Partial<ProviderConnectionConfig>) {
  return resolveActiveProviderStatus(externalSettings(provider, config), null).usability;
}

describe('resolveActiveProviderStatus', () => {
  it('reports builtin_not_running without a running server', () => {
    expect(resolveActiveProviderStatus(createDefaultProviderSettings(), null)).toEqual({
      activeProvider: 'custom',
      mode: 'builtin',
      usability: { issue: 'builtin_not_running', ok: false },
    });
  });

  it('describes the running built-in server without the key of the stored external provider', () => {
    const settings = withProviderConfig(createDefaultProviderSettings(), 'custom', {
      apiKey: 'sk-stored',
      model: 'stored-model',
      url: 'http://127.0.0.1:6001',
    });

    expect(resolveActiveProviderStatus(settings, SERVER).usability).toEqual({
      endpoint: {
        apiKey: null,
        apiKind: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:5001',
        contextSize: 8192,
        model: 'Гемма-27B.gguf',
      },
      ok: true,
    });
  });

  it.each([null, '   '])('names a built-in model reported as %o local-model', (model) => {
    expect(resolveActiveProviderStatus(createDefaultProviderSettings(), { ...SERVER, model }).usability).toMatchObject({
      endpoint: { model: 'local-model' },
      ok: true,
    });
  });

  it.each<[string, ProviderType, Partial<ProviderConnectionConfig>]>([
    ['url_missing', 'custom', { url: '' }],
    ['url_missing', 'openai', { url: ' \t ' }],
    ['url_invalid', 'custom', { url: 'ftp://127.0.0.1:6001' }],
    ['url_invalid', 'anthropic', { url: 'not-a-url' }],
    ['url_login_unsupported', 'custom', { url: 'http://писатель:пароль@127.0.0.1:6001' }],
    ['url_login_unsupported', 'custom', { url: 'http://writer@127.0.0.1:6001' }],
    ['url_login_unsupported', 'openai', { url: 'https://:hunter2@proxy.example/v1' }],
    ['api_key_missing', 'openai', { model: 'gpt-4o' }],
    ['api_key_missing', 'openai', { apiKey: '   ', model: 'gpt-4o' }],
    ['api_key_missing', 'anthropic', { apiKey: 'sk-canary\nbreak' }],
    ['model_missing', 'openai', { apiKey: 'sk-canary' }],
    ['model_missing', 'anthropic', { apiKey: 'sk-canary', model: '   ' }],
  ])('reports %s for %s with %o, and nothing of what is stored', (issue, provider, config) => {
    expect(externalUsability(provider, config)).toEqual({ issue, ok: false });
  });

  it('resolves a cloud provider with the key trimmed, the url normalized and no known context size', () => {
    expect(
      externalUsability('anthropic', {
        apiKey: ' sk-ant-stored ',
        model: ' claude-sonnet-4-5 ',
        url: ' HTTPS://API.anthropic.com/v1// ',
      }),
    ).toEqual({
      endpoint: {
        apiKey: 'sk-ant-stored',
        apiKind: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        contextSize: null,
        model: 'claude-sonnet-4-5',
      },
      ok: true,
    });
  });

  it.each([
    null,
    'sk-canary\nbreak',
  ])('uses a local provider whose key is %o without one, on its default model', (apiKey) => {
    expect(externalUsability('custom', { apiKey, model: null, url: 'http://127.0.0.1:6001' })).toMatchObject({
      endpoint: { apiKey: null, model: 'local-model' },
      ok: true,
    });
  });
});

describe('resolveProviderTarget', () => {
  it('keeps the address of a url with a login out of the refusal', () => {
    expect(resolveProviderTarget(externalSettings('custom', { url: 'http://writer:hunter2@127.0.0.1' }), null)).toEqual(
      {
        baseUrl: null,
        issue: 'url_login_unsupported',
        ok: false,
      },
    );
  });

  it('reads a url with an @ in its path or an empty login as an ordinary address', () => {
    expect(
      resolveProviderTarget(externalSettings('custom', { url: 'http://:@127.0.0.1:6001/@writer:5' }), null),
    ).toEqual({
      ok: true,
      target: { apiKey: null, apiKind: 'openai-compatible', baseUrl: 'http://127.0.0.1:6001/@writer:5' },
    });
  });

  it('needs no model, so the models of a cloud provider can be listed before one is chosen', () => {
    expect(resolveProviderTarget(externalSettings('openai', { apiKey: 'sk-stored' }), null)).toEqual({
      ok: true,
      target: { apiKey: 'sk-stored', apiKind: 'openai-cloud', baseUrl: 'https://api.openai.com/v1' },
    });
  });

  it('keeps the usable address of a provider that only lacks its key', () => {
    expect(resolveProviderTarget(externalSettings('openai', { url: 'https://api.openai.com/' }), null)).toEqual({
      baseUrl: 'https://api.openai.com',
      issue: 'api_key_missing',
      ok: false,
    });
  });

  it('reports builtin_not_running without a running server', () => {
    expect(resolveProviderTarget(createDefaultProviderSettings(), null)).toEqual({
      baseUrl: null,
      issue: 'builtin_not_running',
      ok: false,
    });
  });
});
