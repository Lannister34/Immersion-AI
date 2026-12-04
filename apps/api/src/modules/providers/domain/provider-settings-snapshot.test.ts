import { describe, expect, it } from 'vitest';

import { createDefaultProviderSettings } from './provider-settings.js';
import { toProviderConfigView, toProviderSettingsSnapshot } from './provider-settings-snapshot.js';

describe('toProviderConfigView', () => {
  it('reports a stored key as configured without carrying it', () => {
    const view = toProviderConfigView({ apiKey: 'sk-secret', model: 'gpt-4o', url: 'https://api.openai.com' });

    expect(view).toEqual({ apiKeyConfigured: true, model: 'gpt-4o', url: 'https://api.openai.com' });
  });

  it('counts a key of spaces as not configured', () => {
    expect(toProviderConfigView({ apiKey: '   ', model: null, url: 'https://api.openai.com' }).apiKeyConfigured).toBe(
      false,
    );
  });

  it('leaves out a model that is not set and keeps an empty url', () => {
    expect(toProviderConfigView({ apiKey: null, model: null, url: '' })).toEqual({ apiKeyConfigured: false, url: '' });
  });
});

describe('toProviderSettingsSnapshot', () => {
  it('maps every provider config to its view', () => {
    const defaults = createDefaultProviderSettings();
    const snapshot = toProviderSettingsSnapshot({
      activeProvider: 'anthropic',
      mode: 'external',
      providerConfigs: {
        ...defaults.providerConfigs,
        anthropic: { apiKey: 'sk-ant-secret', model: null, url: 'https://api.anthropic.com/v1' },
      },
    });

    expect(snapshot.providerConfigs).toEqual({
      anthropic: { apiKeyConfigured: true, url: 'https://api.anthropic.com/v1' },
      custom: { apiKeyConfigured: false, model: 'local-model', url: 'http://127.0.0.1:5001' },
      koboldcpp: { apiKeyConfigured: false, model: 'local-model', url: 'http://127.0.0.1:5001' },
      openai: { apiKeyConfigured: false, url: 'https://api.openai.com/v1' },
    });
    expect(JSON.stringify(snapshot)).not.toContain('sk-ant-secret');
  });
});
