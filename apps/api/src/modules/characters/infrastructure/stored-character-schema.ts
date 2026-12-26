import { z } from 'zod';

import { StoredListSchema, StoredTextSchema } from '../../../platform/storage/stored-field-schemas.js';

export const StoredCharacterSchema = z.object({
  description: StoredTextSchema,
  example_dialogue: StoredTextSchema,
  exampleDialogue: StoredTextSchema,
  first_message: StoredTextSchema,
  firstMessage: StoredTextSchema,
  name: StoredTextSchema,
  personality: StoredTextSchema,
  scenario: StoredTextSchema,
  system_prompt: StoredTextSchema,
  systemPrompt: StoredTextSchema,
  tags: StoredListSchema,
});
export type StoredCharacter = z.infer<typeof StoredCharacterSchema>;
