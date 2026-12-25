import { z } from 'zod';

export const WindowsPickerResultSchema = z.object({
  path: z.string().min(1).nullable(),
});
