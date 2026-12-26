import { z } from 'zod';

export const StoredTextSchema = z.string().optional().catch(undefined);

export const StoredListSchema = z.array(z.unknown()).optional().catch(undefined);
