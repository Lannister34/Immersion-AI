import { z } from 'zod';

export const LlamaHealthResponseSchema = z.object({
  status: z.string(),
});
