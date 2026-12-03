import { LibraryPromptIdSchema } from '@immersion/contracts/prompt-library';
import { z } from 'zod';

export const LibraryPromptRouteParamsSchema = z.object({
  promptId: LibraryPromptIdSchema,
});
