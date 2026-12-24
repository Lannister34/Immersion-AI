import type { ProviderDefinition } from '@immersion/contracts/providers';
import type { FieldErrors, ResolverOptions } from 'react-hook-form';
import { describe, expect, it } from 'vitest';

import { zodFormResolver } from '../../../shared/forms/zod-form-resolver';
import { type ProviderFormValues, providerFormSchema } from './provider-form';
import { toProviderFormValues } from './provider-form-values';

const CUSTOM: ProviderDefinition = {
  apiKind: 'openai-compatible',
  fields: [
    { defaultValue: 'http://127.0.0.1:5001', key: 'url', required: true, type: 'text' },
    { key: 'apiKey', required: false, type: 'password' },
    { defaultValue: 'local-model', key: 'model', required: false, type: 'text' },
  ],
  label: 'OpenAI-совместимый API',
  type: 'custom',
};

const OPTIONS: ResolverOptions<ProviderFormValues> = { fields: {}, shouldUseNativeValidation: false };

function formOf(overrides: Partial<ProviderFormValues>): ProviderFormValues {
  return { clearApiKey: false, model: 'local', newApiKey: '', url: 'http://127.0.0.1:5001', ...overrides };
}

async function errorsOf(overrides: Partial<ProviderFormValues>): Promise<FieldErrors<ProviderFormValues>> {
  const result = await zodFormResolver(providerFormSchema)(formOf(overrides), undefined, OPTIONS);
  return result.errors;
}

describe('providerFormSchema', () => {
  it('trims the fields and leaves an untyped key out, so the saved key stays', () => {
    const patch = providerFormSchema.parse(
      formOf({ model: ' local ', newApiKey: '   ', url: ' http://127.0.0.1:5001 ' }),
    );

    expect(patch).toEqual({ model: 'local', url: 'http://127.0.0.1:5001' });
  });

  it('sends a typed key trimmed and an empty one when removal was requested', () => {
    expect(providerFormSchema.parse(formOf({ newApiKey: ' sk-new ' })).apiKey).toBe('sk-new');
    expect(providerFormSchema.parse(formOf({ clearApiKey: true })).apiKey).toBe('');
  });

  it('sends an empty model so a cleared model falls back to the provider default', () => {
    expect(providerFormSchema.parse(formOf({ model: '  ' })).model).toBe('');
  });

  it('the url is required, keeps its scheme and stays within the contract length', async () => {
    expect((await errorsOf({ url: '   ' })).url?.message).toBe('Заполните поле');
    expect((await errorsOf({ url: '127.0.0.1:5001' })).url?.message).toMatch(/с http:\/\/ или https:\/\//u);
    expect((await errorsOf({ url: `http://${'а'.repeat(2000)}.рф` })).url?.message).toMatch(/^Не длиннее/u);
  });

  it.each([
    'localhost:5001',
    'ftp://127.0.0.1:5001',
    'C:\\Модели',
  ])('refuses %s, which parses as an address but is not http or https', async (url) => {
    expect((await errorsOf({ url })).url?.message).toMatch(/с http:\/\/ или https:\/\//u);
  });

  it('a key that no header can carry is refused in the words of the contract, a long one by its length', async () => {
    expect((await errorsOf({ newApiKey: 'ключ' })).newApiKey?.message).toMatch(/только видимые латинские символы/u);
    expect((await errorsOf({ newApiKey: 'k'.repeat(501) })).newApiKey?.message).toMatch(/^Не длиннее 500/u);
  });
});

describe('toProviderFormValues', () => {
  it('starts with no key typed and no removal requested, whatever is saved', () => {
    const view = { apiKeyConfigured: true, model: 'gpt-4o', url: 'https://api.openai.com/v1' };

    expect(toProviderFormValues(view, CUSTOM)).toEqual({
      clearApiKey: false,
      model: 'gpt-4o',
      newApiKey: '',
      url: 'https://api.openai.com/v1',
    });
  });

  it('fills a provider without a saved config from the catalog defaults', () => {
    expect(toProviderFormValues(undefined, CUSTOM)).toEqual({
      clearApiKey: false,
      model: 'local-model',
      newApiKey: '',
      url: 'http://127.0.0.1:5001',
    });
  });

  it('a saved config round-trips through the form without naming the key', () => {
    const view = { apiKeyConfigured: true, model: 'gpt-4o', url: 'https://api.openai.com/v1' };

    expect(providerFormSchema.parse(toProviderFormValues(view, CUSTOM))).toEqual({
      model: 'gpt-4o',
      url: 'https://api.openai.com/v1',
    });
  });
});
