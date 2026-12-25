import { z } from 'zod';

export const StoredRuntimeProcessSchema = z.looseObject({
  pid: z.number().int().positive(),
  port: z.number().int().nonnegative(),
  model: z.string(),
  modelPath: z.string().min(1),
  mmprojPath: z.string().min(1).nullable().default(null),
  launchConfig: z.unknown().optional(),
  executablePath: z.string().min(1).nullable().default(null),
  processStartTime: z.iso.datetime().nullable().default(null),
});
