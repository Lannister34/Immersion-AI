import { z } from 'zod';

import { isStoredObject } from './stored-object.js';

export const StoredObjectSchema = z.custom<Record<string, unknown>>(isStoredObject);
