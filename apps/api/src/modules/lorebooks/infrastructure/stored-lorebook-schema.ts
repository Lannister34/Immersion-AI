import { z } from 'zod';

import { StoredListSchema, StoredTextSchema } from '../../../platform/storage/stored-field-schemas.js';

export const StoredLorebookSchema = z.object({
  entries: z.unknown().optional(),
  name: StoredTextSchema,
  tags: StoredListSchema,
});
export type StoredLorebook = z.infer<typeof StoredLorebookSchema>;
