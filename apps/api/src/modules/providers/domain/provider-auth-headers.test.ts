import type { ProviderApiKind } from '@immersion/contracts/providers';
import { describe, expect, it } from 'vitest';

import { providerAuthHeaders } from './provider-auth-headers.js';

describe('providerAuthHeaders', () => {
  it.each<[ProviderApiKind, Record<string, string>, Record<string, string>]>([
    ['anthropic', { 'anthropic-version': '2023-06-01', 'x-api-key': 'sk-test' }, { 'anthropic-version': '2023-06-01' }],
    ['openai-cloud', { Authorization: 'Bearer sk-test' }, {}],
    ['openai-compatible', { Authorization: 'Bearer sk-test' }, {}],
  ])('authenticates %s its own way and sends no key header without a key', (apiKind, withKey, withoutKey) => {
    expect(providerAuthHeaders[apiKind]('sk-test')).toEqual(withKey);
    expect(providerAuthHeaders[apiKind](null)).toEqual(withoutKey);
  });
});
