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

  it('puts an issue inside the list a text field parses to on that text field', async () => {
    const schema = z.object({
      tagsText: z
        .string()
        .transform((text) => text.split(','))
        .pipe(z.array(z.string().max(4)).max(2)),
    });

    const longItem = await zodFormResolver(schema)({ tagsText: 'нуар,гавань' }, undefined, {
      fields: {},
      shouldUseNativeValidation: false,
    });
    const extraItem = await zodFormResolver(schema)({ tagsText: 'а,б,в' }, undefined, {
      fields: {},
      shouldUseNativeValidation: false,
    });

    expect(longItem.errors).toEqual({ tagsText: { message: 'Не длиннее 4 символов', type: 'too_big' } });
    expect(extraItem.errors).toEqual({ tagsText: { message: 'Не больше 2 элементов', type: 'too_big' } });
  });
});
