import { z } from 'zod';

import { StoredListSchema, StoredTextSchema } from '../../../platform/storage/stored-field-schemas.js';

export const StoredScenarioSchema = z.object({
  concept: StoredTextSchema,
  content: StoredTextSchema,
  firstMessage: StoredTextSchema,
  name: StoredTextSchema,
  tags: StoredListSchema,
});
export type StoredScenario = z.infer<typeof StoredScenarioSchema>;
