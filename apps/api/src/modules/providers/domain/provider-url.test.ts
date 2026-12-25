import { describe, expect, it } from 'vitest';

import {
  normalizeProviderBaseUrl,
  resolveProviderApiUrl,
  resolveProviderModelUrl,
  resolveProviderServerRoot,
} from './provider-url.js';

interface UsableUrl {
  readonly stored: string;
  readonly base: string;
  readonly models: string;
  readonly root: string;
}

const USABLE_URLS: readonly UsableUrl[] = [
  {
    stored: 'http://127.0.0.1:5001',
    base: 'http://127.0.0.1:5001',
    models: 'http://127.0.0.1:5001/v1/models',
    root: 'http://127.0.0.1:5001',
  },
  {
    stored: 'http://127.0.0.1:5001///',
    base: 'http://127.0.0.1:5001',
    models: 'http://127.0.0.1:5001/v1/models',
    root: 'http://127.0.0.1:5001',
  },
  {
    stored: 'https://api.openai.com/v1',
    base: 'https://api.openai.com/v1',
    models: 'https://api.openai.com/v1/models',
    root: 'https://api.openai.com',
  },
  {
    stored: '  https://api.anthropic.com/v1/  ',
    base: 'https://api.anthropic.com/v1',
    models: 'https://api.anthropic.com/v1/models',
    root: 'https://api.anthropic.com',
  },
  {
    stored: 'HTTPS://API.OpenAI.COM:443/v1//',
    base: 'https://api.openai.com/v1',
    models: 'https://api.openai.com/v1/models',
    root: 'https://api.openai.com',
  },
  {
    stored: 'https://proxy.example/openai/v1/',
    base: 'https://proxy.example/openai/v1',
    models: 'https://proxy.example/openai/v1/models',
    root: 'https://proxy.example/openai',
  },
  {
    stored: 'https://proxy.example/v1/openai',
    base: 'https://proxy.example/v1/openai',
    models: 'https://proxy.example/v1/openai/v1/models',
    root: 'https://proxy.example/v1/openai',
  },
  {
    stored: 'https://proxy.example/V1',
    base: 'https://proxy.example/V1',
    models: 'https://proxy.example/V1/v1/models',
    root: 'https://proxy.example/V1',
  },
  {
    stored: 'https://proxy.example/notv1',
    base: 'https://proxy.example/notv1',
    models: 'https://proxy.example/notv1/v1/models',
    root: 'https://proxy.example/notv1',
  },
  {
    stored: 'http://[0:0:0:0:0:0:0:1]:5001/v1',
    base: 'http://[::1]:5001/v1',
    models: 'http://[::1]:5001/v1/models',
    root: 'http://[::1]:5001',
  },
  {
    stored: 'https://пример.рф/модели/v1',
    base: 'https://xn--e1afmkfd.xn--p1ai/%D0%BC%D0%BE%D0%B4%D0%B5%D0%BB%D0%B8/v1',
    models: 'https://xn--e1afmkfd.xn--p1ai/%D0%BC%D0%BE%D0%B4%D0%B5%D0%BB%D0%B8/v1/models',
    root: 'https://xn--e1afmkfd.xn--p1ai/%D0%BC%D0%BE%D0%B4%D0%B5%D0%BB%D0%B8',
  },
  {
    stored: 'https://user:secret@proxy.example/v1',
    base: 'https://user:secret@proxy.example/v1',
    models: 'https://user:secret@proxy.example/v1/models',
    root: 'https://user:secret@proxy.example',
  },
  {
    stored: 'https://proxy.example/api?tenant=/v1',
    base: 'https://proxy.example/api?tenant=/v1',
    models: 'https://proxy.example/api?tenant=/v1/models',
    root: 'https://proxy.example/api?tenant=',
  },
  {
    stored: 'https:\\\\proxy.example\\v1\\',
    base: 'https://proxy.example/v1',
    models: 'https://proxy.example/v1/models',
    root: 'https://proxy.example',
  },
  {
    stored: 'http:127.0.0.1:5001',
    base: 'http://127.0.0.1:5001',
    models: 'http://127.0.0.1:5001/v1/models',
    root: 'http://127.0.0.1:5001',
  },
];

describe('provider URLs', () => {
  it.each(USABLE_URLS)('turns the stored $stored into the same request URLs every caller uses', ({
    base,
    models,
    root,
    stored,
  }) => {
    expect(normalizeProviderBaseUrl(stored)).toBe(base);
    expect(resolveProviderApiUrl(base, 'models')).toBe(models);
    expect(resolveProviderServerRoot(base)).toBe(root);
  });

  it.each(USABLE_URLS)('leaves the normalized $base as it is', ({ base }) => {
    expect(normalizeProviderBaseUrl(base)).toBe(base);
  });

  it.each([
    '',
    '   ',
    '/',
    'not-a-url',
    '/v1',
    '127.0.0.1:5001',
    'localhost:5001',
    'ftp://127.0.0.1:5001',
    'file:///C:/models',
    'javascript:alert(1)',
    'http://',
    'http://127.0.0.1:99999',
  ])('returns null for the unusable URL "%s"', (stored) => {
    expect(normalizeProviderBaseUrl(stored)).toBeNull();
  });

  it('joins every API path the clients call', () => {
    expect(resolveProviderApiUrl('http://127.0.0.1:5001', 'chat/completions')).toBe(
      'http://127.0.0.1:5001/v1/chat/completions',
    );
    expect(resolveProviderApiUrl('https://api.anthropic.com/v1', 'messages')).toBe(
      'https://api.anthropic.com/v1/messages',
    );
  });

  it('keeps a model id inside its own path segment', () => {
    expect(resolveProviderModelUrl('https://api.anthropic.com/v1', 'claude-sonnet-4-5')).toBe(
      'https://api.anthropic.com/v1/models/claude-sonnet-4-5',
    );
    expect(resolveProviderModelUrl('https://proxy.example', 'org/клод 4?#')).toBe(
      'https://proxy.example/v1/models/org%2F%D0%BA%D0%BB%D0%BE%D0%B4%204%3F%23',
    );
  });
});
