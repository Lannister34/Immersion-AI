import { z } from 'zod';

export const KoboldTokenCountPayloadSchema = z.object({ value: z.number().nonnegative() });
