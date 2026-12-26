import type { z } from 'zod';

import { isAbortError } from '../../../../platform/abort-error.js';
import { unreadableProviderReply } from './unreadable-provider-reply.js';

export async function readJsonPayload<TPayload>(response: Response, schema: z.ZodType<TPayload>): Promise<TPayload> {
  try {
    return schema.parse(JSON.parse(await response.text()));
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }

    throw unreadableProviderReply('Provider returned an invalid response', error);
  }
}
