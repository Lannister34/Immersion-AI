import { describe, expect, it } from 'vitest';

import { createDefaultProviderSettings } from '../domain/provider-settings.js';
import { decodeProviderSettings, encodeProviderSettings } from './stored-provider-settings.js';

describe('decodeProviderSettings', () => {
  it('reads an empty document as the defaults with nothing ignored', () => {
    expect(decodeProviderSettings({})).toEqual({ ignoredFields: [], settings: createDefaultProviderSettings() });
  });

  it('reads an unknown backendMode as builtin and an unknown activeProvider as custom', () => {
    const decoded = decodeProviderSettings({ activeProvider: 'ollama', backendMode: 'cloud' });

    expect(decoded.settings).toMatchObject({ activeProvider: 'custom', mode: 'builtin' });
    expect(decoded.ignoredFields).toEqual(['backendMode', 'activeProvider']);
  });

  it('treats a stored empty or blank apiKey as no key without reporting it', () => {
    const decoded = decodeProviderSettings({
      providerConfigs: { custom: { apiKey: '   ', url: 'http://127.0.0.1:6001' }, openai: { apiKey: '' } },
    });

    expect(decoded.settings.providerConfigs.openai.apiKey).toBeNull();
    expect(decoded.settings.providerConfigs.custom.apiKey).toBeNull();
    expect(decoded.ignoredFields).toEqual([]);
  });

  it('keeps a stored blank url as stored', () => {
    const decoded = decodeProviderSettings({ providerConfigs: { custom: { url: '' }, openai: { url: '   ' } } });

    expect(decoded.settings.providerConfigs.custom.url).toBe('');
    expect(decoded.settings.providerConfigs.openai.url).toBe('   ');
  });

  it('reads a non-string url as an empty url and reports it', () => {
    const decoded = decodeProviderSettings({ providerConfigs: { custom: { url: 6001 } } });

    expect(decoded.settings.providerConfigs.custom.url).toBe('');
    expect(decoded.ignoredFields).toEqual(['providerConfigs.custom.url']);
  });

  it('reads a missing url as the catalog default url', () => {
    expect(
      decodeProviderSettings({ providerConfigs: { openai: { apiKey: 'sk-1' } } }).settings.providerConfigs.openai,
    ).toEqual({ apiKey: 'sk-1', model: null, url: 'https://api.openai.com/v1' });
  });

  it('fills the catalog default model for a local provider with no or a blank model, and none for a cloud one', () => {
    const { providerConfigs } = decodeProviderSettings({
      providerConfigs: { anthropic: { model: '' }, custom: { model: ' ' }, koboldcpp: {} },
    }).settings;

    expect(providerConfigs.custom.model).toBe('local-model');
    expect(providerConfigs.koboldcpp.model).toBe('local-model');
    expect(providerConfigs.anthropic.model).toBeNull();
  });

  it('keeps a non-ASCII model name and key verbatim', () => {
    const { custom } = decodeProviderSettings({
      providerConfigs: { custom: { apiKey: 'ключ', model: 'Сайга-13б', url: 'http://127.0.0.1:6001' } },
    }).settings.providerConfigs;

    expect(custom).toEqual({ apiKey: 'ключ', model: 'Сайга-13б', url: 'http://127.0.0.1:6001' });
  });

  it('reads a provider config or a providerConfigs value that is not an object as the defaults', () => {
    const defaults = createDefaultProviderSettings();
    const brokenConfig = decodeProviderSettings({
      providerConfigs: { custom: ['http://127.0.0.1:6001'], openai: null },
    });
    const brokenConfigs = decodeProviderSettings({ providerConfigs: 'http://127.0.0.1:6001' });

    expect(brokenConfig.settings.providerConfigs).toEqual(defaults.providerConfigs);
    expect(brokenConfig.ignoredFields).toEqual(['providerConfigs.custom', 'providerConfigs.openai']);
    expect(brokenConfigs.settings.providerConfigs).toEqual(defaults.providerConfigs);
    expect(brokenConfigs.ignoredFields).toEqual(['providerConfigs']);
  });

  it('migrates the active legacy connection preset when providerConfigs is absent', () => {
    const decoded = decodeProviderSettings({
      activeConnectionPresetId: 'cloud',
      connectionPresets: [
        { id: 'local', url: 'http://127.0.0.1:5001' },
        { apiKey: 'sk-legacy', id: 'cloud', model: 'gpt-4o', provider: 'openai', url: 'https://api.openai.com/v1' },
      ],
    });

    expect(decoded.settings.activeProvider).toBe('openai');
    expect(decoded.settings.providerConfigs.openai).toEqual({
      apiKey: 'sk-legacy',
      model: 'gpt-4o',
      url: 'https://api.openai.com/v1',
    });
    expect(decoded.settings.providerConfigs.custom).toEqual(createDefaultProviderSettings().providerConfigs.custom);
  });

  it('migrates the first legacy preset as custom when none is marked active, skipping a broken one', () => {
    const decoded = decodeProviderSettings({
      connectionPresets: [{ provider: 'ollama', url: 'http://127.0.0.1:11434' }, { url: 'http://127.0.0.1:7001' }],
    });

    expect(decoded.settings.activeProvider).toBe('custom');
    expect(decoded.settings.providerConfigs.custom).toEqual({
      apiKey: null,
      model: 'local-model',
      url: 'http://127.0.0.1:7001',
    });
    expect(decoded.ignoredFields).toEqual(['connectionPresets.0']);
  });

  it('keeps a stored activeProvider over the migrated one', () => {
    const decoded = decodeProviderSettings({
      activeProvider: 'koboldcpp',
      connectionPresets: [{ provider: 'openai', url: 'https://api.openai.com/v1' }],
    });

    expect(decoded.settings.activeProvider).toBe('koboldcpp');
  });

  it('ignores connectionPresets once providerConfigs exists', () => {
    const decoded = decodeProviderSettings({
      connectionPresets: [{ provider: 'openai', url: 'https://legacy.example/v1' }],
      providerConfigs: {},
    });

    expect(decoded.settings).toEqual(createDefaultProviderSettings());
    expect(decoded.ignoredFields).toEqual([]);
  });
});

describe('encodeProviderSettings', () => {
  it('replaces the provider keys and keeps every other document key', () => {
    const document = {
      activeConnectionPresetId: 'legacy',
      backendMode: 'cloud',
      connectionPresets: [{ id: 'legacy', url: 'http://127.0.0.1:7001' }],
      userName: 'Миша',
    };

    const encoded = encodeProviderSettings(decodeProviderSettings({ providerConfigs: {} }).settings, document);

    expect(encoded).toMatchObject({
      activeConnectionPresetId: 'legacy',
      activeProvider: 'custom',
      backendMode: 'builtin',
      connectionPresets: [{ id: 'legacy', url: 'http://127.0.0.1:7001' }],
      userName: 'Миша',
    });
  });

  it('keeps unknown keys of a stored provider config and unknown provider entries', () => {
    const document = {
      providerConfigs: {
        ollama: { url: 'http://127.0.0.1:11434' },
        openai: {
          apiKey: 'sk-saved',
          legacyToken: 'sk-legacy',
          organization: 'org-1',
          url: 'https://api.openai.com/v1',
        },
      },
    };

    const { providerConfigs } = encodeProviderSettings(decodeProviderSettings(document).settings, document);

    expect(providerConfigs).toMatchObject({
      ollama: { url: 'http://127.0.0.1:11434' },
      openai: {
        apiKey: 'sk-saved',
        legacyToken: 'sk-legacy',
        organization: 'org-1',
        url: 'https://api.openai.com/v1',
      },
    });
  });

  it('removes a cleared key or model from the stored config', () => {
    const document = {
      providerConfigs: { openai: { apiKey: 'sk-saved', model: 'gpt-4o', url: 'https://api.openai.com/v1' } },
    };
    const settings = decodeProviderSettings(document).settings;
    const cleared = {
      ...settings,
      providerConfigs: {
        ...settings.providerConfigs,
        openai: { apiKey: null, model: null, url: 'https://api.openai.com/v1' },
      },
    };

    expect(encodeProviderSettings(cleared, document).providerConfigs).toMatchObject({
      openai: { url: 'https://api.openai.com/v1' },
    });
    expect(encodeProviderSettings(cleared, document).providerConfigs).not.toHaveProperty('openai.apiKey');
    expect(encodeProviderSettings(cleared, document).providerConfigs).not.toHaveProperty('openai.model');
  });

  it('writes what it reads back unchanged', () => {
    const document = {
      activeProvider: 'anthropic',
      backendMode: 'external',
      providerConfigs: { anthropic: { apiKey: 'sk-ant', model: 'claude-sonnet-4-5', url: '' } },
    };
    const settings = decodeProviderSettings(document).settings;
    const encoded = encodeProviderSettings(settings, document);

    expect(decodeProviderSettings(encoded)).toEqual({ ignoredFields: [], settings });
    expect(encodeProviderSettings(settings, encoded)).toEqual(encoded);
  });
});
