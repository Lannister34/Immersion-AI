import { z } from 'zod';

export const OpenAiModelListSchema = z.strictObject({
  data: z.array(
    z.strictObject({
      created: z.number().int(),
      id: z.string(),
      object: z.literal('model'),
      owned_by: z.literal('immersion'),
    }),
  ),
  object: z.literal('list'),
});
export type OpenAiModelList = z.infer<typeof OpenAiModelListSchema>;
