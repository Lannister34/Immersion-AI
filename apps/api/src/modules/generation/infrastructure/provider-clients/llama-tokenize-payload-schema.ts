import { z } from 'zod';

export const LlamaTokenizePayloadSchema = z.object({ tokens: z.array(z.unknown()) });
