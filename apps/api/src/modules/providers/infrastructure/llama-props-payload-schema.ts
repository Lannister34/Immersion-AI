import { z } from 'zod';

export const LlamaPropsPayloadSchema = z.object({
  modalities: z.object({ vision: z.boolean() }),
});

export type LlamaPropsPayload = z.infer<typeof LlamaPropsPayloadSchema>;
