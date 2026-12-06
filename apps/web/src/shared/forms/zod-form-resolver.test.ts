import type { ResolverOptions } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { decimalTextSchema } from './decimal-text';
import { zodFormResolver } from './zod-form-resolver';

interface PresetValues {
  limit: { amount: string; unlimited: boolean };
  name: string;
}

const presetSchema = z.object({
  limit: z.object({ amount: decimalTextSchema(z.number().int().positive()), unlimited: z.boolean() }),
  name: z.string().trim().min(1).max(5),
});

const OPTIONS: ResolverOptions<PresetValues> = { fields: {}, shouldUseNativeValidation: false };

describe('zodFormResolver', () => {
  it('maps a too long name to the name field in Russian', async () => {
    const result = await zodFormResolver(presetSchema)(
      { limit: { amount: '3', unlimited: false }, name: 'Длинное имя' },
      undefined,
      OPTIONS,
    );

    expect(result.errors).toEqual({ name: { message: 'Не длиннее 5 символов', type: 'too_big' } });
  });

  it('puts a nested issue on its nested field and keeps errors of other fields', async () => {
    const result = await zodFormResolver(presetSchema)(
      { limit: { amount: '', unlimited: false }, name: '' },
      undefined,
      OPTIONS,
    );

    expect(result.errors).toEqual({
      limit: { amount: { message: 'Заполните поле', type: 'invalid_type' } },
      name: { message: 'Заполните поле', type: 'too_small' },
    });
  });

  it('passes the transformed command to submit', async () => {
    const result = await zodFormResolver(presetSchema)(
      { limit: { amount: ' 600 ', unlimited: false }, name: ' Маяк ' },
      undefined,
      OPTIONS,
    );

    expect(result).toEqual({ errors: {}, values: { limit: { amount: 600, unlimited: false }, name: 'Маяк' } });
  });
});
