import { z } from 'zod';

import { StoredObjectSchema } from '../../../platform/storage/stored-object-schema.js';

export const StoredLorebookSchema = z.object({
  entries: z
    .union([z.array(z.unknown()), StoredObjectSchema])
    .optional()
    .catch(undefined),
  name: z.string().optional().catch(undefined),
  tags: z.array(z.unknown()).optional().catch(undefined),
});
export type StoredLorebook = z.infer<typeof StoredLorebookSchema>;
