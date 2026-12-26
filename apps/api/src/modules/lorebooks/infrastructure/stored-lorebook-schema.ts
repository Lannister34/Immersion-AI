import { z } from 'zod';

import { StoredListSchema, StoredTextSchema } from '../../../platform/storage/stored-field-schemas.js';
import { StoredObjectSchema } from '../../../platform/storage/stored-object-schema.js';

export const StoredLorebookSchema = z.object({
  entries: z
    .union([z.array(z.unknown()), StoredObjectSchema])
    .optional()
    .catch(undefined),
  name: StoredTextSchema,
  tags: StoredListSchema,
});
export type StoredLorebook = z.infer<typeof StoredLorebookSchema>;
