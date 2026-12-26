import { z } from 'zod';

const StoredTextSchema = z.string().optional().catch(undefined);

export const StoredScenarioSchema = z.object({
  concept: StoredTextSchema,
  content: StoredTextSchema,
  firstMessage: StoredTextSchema,
  name: StoredTextSchema,
  tags: z.array(z.unknown()).optional().catch(undefined),
});
export type StoredScenario = z.infer<typeof StoredScenarioSchema>;
