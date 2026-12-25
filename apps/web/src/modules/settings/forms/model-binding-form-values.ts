import type { ModelBindingFormValues } from './model-binding-form';

export function emptyModelBindingFormValues(presetId: string): ModelBindingFormValues {
  return { modelName: '', presetId };
}
