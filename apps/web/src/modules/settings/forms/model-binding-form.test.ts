import type { FieldErrors } from 'react-hook-form';
import { describe, expect, it } from 'vitest';

import { zodFormResolver } from '../../../shared/forms/zod-form-resolver';
import { type ModelBindingFormValues, modelBindingFormSchema } from './model-binding-form';
import { emptyModelBindingFormValues } from './model-binding-form-values';

async function errorsOf(values: ModelBindingFormValues): Promise<FieldErrors<ModelBindingFormValues>> {
  const result = await zodFormResolver(modelBindingFormSchema)(values, undefined, {
    fields: {},
    shouldUseNativeValidation: false,
  });
  return result.errors;
}

describe('modelBindingFormSchema', () => {
  it('trims the model name and keeps the spaces, slashes and Cyrillic inside it', () => {
    expect(modelBindingFormSchema.parse({ modelName: '  Маяк #2/Q5 K.gguf ', presetId: 'a' })).toEqual({
      modelName: 'Маяк #2/Q5 K.gguf',
      presetId: 'a',
    });
  });

  it('an empty form and a name of spaces lack only the model name', async () => {
    const missingName = { modelName: { message: 'Заполните поле', type: 'too_small' } };

    expect(await errorsOf(emptyModelBindingFormValues(''))).toEqual(missingName);
    expect(await errorsOf({ modelName: '   ', presetId: 'a' })).toEqual(missingName);
  });
});
