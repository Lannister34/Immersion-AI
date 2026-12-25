import { ModelPresetBindingDtoSchema } from '@immersion/contracts/settings';
import { z } from 'zod';

export type ModelBindingFormValues = {
  modelName: string;
  presetId: string;
};

export const modelBindingFormSchema: z.ZodType<ModelBindingFormValues, ModelBindingFormValues> = z.object({
  modelName: z.string().trim().pipe(ModelPresetBindingDtoSchema.shape.modelName),
  presetId: z.string(),
});
