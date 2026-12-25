import { z } from 'zod';

export const WindowsProcessSchema = z.object({
  executablePath: z.string().min(1).nullable(),
  startTime: z.iso.datetime().nullable(),
});
