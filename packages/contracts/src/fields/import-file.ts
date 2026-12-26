import { z } from 'zod';

import { base64LengthFor } from './base64-length.js';
import { LIBRARY_IMPORT_FILE_NAME_MAX_LENGTH, LIBRARY_IMPORT_MAX_BYTES } from './upload-limits.js';

export const ImportFileCommandSchema = z.object({
  contentBase64: z.string().max(base64LengthFor(LIBRARY_IMPORT_MAX_BYTES)),
  fileName: z.string().trim().min(1).max(LIBRARY_IMPORT_FILE_NAME_MAX_LENGTH),
});
export type ImportFileCommand = z.infer<typeof ImportFileCommandSchema>;
