import { z } from 'zod';

const LmStudioModelSchema = z.object({
  capabilities: z.object({ vision: z.boolean() }).optional().catch(undefined),
  id: z.string().optional().catch(undefined),
  key: z.string().optional().catch(undefined),
  type: z.string().optional().catch(undefined),
});

export type LmStudioModel = z.infer<typeof LmStudioModelSchema>;

const LmStudioModelListSchema = z.array(LmStudioModelSchema.nullable().catch(null)).nullish();

export const LmStudioModelsPayloadSchema = z.object({
  data: LmStudioModelListSchema,
  models: LmStudioModelListSchema,
});

export type LmStudioModelsPayload = z.infer<typeof LmStudioModelsPayloadSchema>;
