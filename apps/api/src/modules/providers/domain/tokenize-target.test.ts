import { describe, expect, it } from 'vitest';

import { createDefaultProviderSettings, withProviderConfig } from './provider-settings.js';
import { resolveActiveProviderStatus } from './provider-usability.js';
import { tokenizeTargetFor } from './tokenize-target.js';

const SERVER = { baseUrl: 'http://127.0.0.1:5001', contextSize: 8192, model: 'Автор/Квен-7B.gguf' };
const BUILTIN = createDefaultProviderSettings();
const EXTERNAL = {
  ...withProviderConfig(BUILTIN, 'custom', { apiKey: 'sk-stored', model: 'qwen3-8b', url: 'http://127.0.0.1:6001' }),
  mode: 'external' as const,
};

describe('tokenizeTargetFor', () => {
  it('targets the running built-in server under the name generation sends it', () => {
    expect(tokenizeTargetFor(resolveActiveProviderStatus(BUILTIN, SERVER))).toEqual({
      baseUrl: 'http://127.0.0.1:5001',
      model: 'Автор/Квен-7B.gguf',
    });
  });

  it('has no target for a stopped built-in server or an external provider, even a usable one', () => {
    const external = resolveActiveProviderStatus(EXTERNAL, SERVER);

    expect(external.usability.ok).toBe(true);
    expect(tokenizeTargetFor(external)).toBeNull();
    expect(tokenizeTargetFor(resolveActiveProviderStatus(BUILTIN, null))).toBeNull();
  });
});
