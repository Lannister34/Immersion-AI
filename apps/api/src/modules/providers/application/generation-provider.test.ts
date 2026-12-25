import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createInMemoryUserSettings } from '../../../test-support/in-memory-user-settings.js';
import type { UserSettingsRecord } from '../../settings/index.js';
import { DEFAULT_OPENAI_COMPATIBLE_MODEL } from '../domain/provider-settings.js';
import { ProviderSettingsRepository } from '../infrastructure/provider-settings-repository.js';
import { GenerationProviderUnavailableError, resolveGenerationProviderEndpoint } from './generation-provider.js';
import type { RunningRuntimeEndpointInfo, RuntimeEndpointPort } from './runtime-endpoint-port.js';

function runtimeRunning(endpoint: RunningRuntimeEndpointInfo | null): RuntimeEndpointPort {
  return { getRunningEndpoint: () => Promise.resolve(endpoint) };
}

function resolveOn(stored: UserSettingsRecord, runtimeEndpoint: RuntimeEndpointPort = runtimeRunning(null)) {
  return resolveGenerationProviderEndpoint({
    providerSettings: new ProviderSettingsRepository({
      document: createInMemoryUserSettings(stored),
      logger: createCapturingLogger().logger,
    }),
    runtimeEndpoint,
  });
}

describe('resolveGenerationProviderEndpoint', () => {
  it('resolves the running builtin endpoint', async () => {
    const endpoint = await resolveOn(
      { backendMode: 'builtin' },
      runtimeRunning({
        baseUrl: 'http://127.0.0.1:5001',
        contextSize: 8192,
        model: 'Гемма-27B.gguf',
        visionProjectorPath: null,
      }),
    );

    expect(endpoint).toEqual({
      apiKey: null,
      apiKind: 'openai-compatible',
      baseUrl: 'http://127.0.0.1:5001',
      contextSize: 8192,
      model: 'Гемма-27B.gguf',
    });
  });

  it('reports a builtin mode without a running server as GenerationProviderUnavailableError', async () => {
    await expect(resolveOn({ backendMode: 'builtin' })).rejects.toBeInstanceOf(GenerationProviderUnavailableError);
  });

  it('reports a blank external URL as GenerationProviderUnavailableError', async () => {
    await expect(
      resolveOn({
        activeProvider: 'custom',
        backendMode: 'external',
        providerConfigs: { custom: { model: 'qwen3-8b', url: '   ' } },
      }),
    ).rejects.toBeInstanceOf(GenerationProviderUnavailableError);
  });

  it('never asks the runtime about an external provider', async () => {
    const endpoint = await resolveOn(
      {
        activeProvider: 'custom',
        backendMode: 'external',
        providerConfigs: { custom: { url: 'http://127.0.0.1:6001' } },
      },
      { getRunningEndpoint: () => Promise.reject(new Error('The runtime was asked.')) },
    );

    expect(endpoint).toMatchObject({ baseUrl: 'http://127.0.0.1:6001', contextSize: null });
  });

  it.each([
    'not-a-url',
    '127.0.0.1:5001',
    'ftp://127.0.0.1:5001',
    'http://',
    '/',
    'user:секрет@192.168.1.5:5001',
    'http://user:секрет@host:99999',
    'ftp://user:секрет@host',
  ])('reports the unusable external URL %s as GenerationProviderUnavailableError, never repeating it, since it may hold a password', async (url) => {
    await expect(
      resolveOn({ activeProvider: 'custom', backendMode: 'external', providerConfigs: { custom: { url } } }),
    ).rejects.toEqual(
      new GenerationProviderUnavailableError('URL внешнего API должен быть абсолютным HTTP(S)-адресом.'),
    );
  });

  it('reports the unusable URL before the missing key, in the order readiness reports them', async () => {
    await expect(
      resolveOn({
        activeProvider: 'openai',
        backendMode: 'external',
        providerConfigs: { openai: { url: 'not-a-url' } },
      }),
    ).rejects.toThrow('URL внешнего API должен быть абсолютным HTTP(S)-адресом.');
  });

  it('carries the external URL normalized', async () => {
    const endpoint = await resolveOn({
      activeProvider: 'custom',
      backendMode: 'external',
      providerConfigs: { custom: { url: '  HTTP://LOCALHOST:6001/proxy/v1//  ' } },
    });

    expect(endpoint.baseUrl).toBe('http://localhost:6001/proxy/v1');
  });

  it('uses the provider default model when none is stored', async () => {
    const endpoint = await resolveOn({
      activeProvider: 'custom',
      backendMode: 'external',
      providerConfigs: { custom: { url: 'http://127.0.0.1:6001' } },
    });

    expect(endpoint).toMatchObject({ baseUrl: 'http://127.0.0.1:6001', model: DEFAULT_OPENAI_COMPATIBLE_MODEL });
  });
});
