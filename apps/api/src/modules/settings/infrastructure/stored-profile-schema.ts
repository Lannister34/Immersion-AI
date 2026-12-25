import { ResponseLanguageSchema } from '@immersion/contracts/settings';
import { z } from 'zod';

export const StoredProfileFieldSchemas = {
  userName: z.string(),
  userPersona: z.string(),
  systemPromptTemplate: z.string(),
  responseLanguage: ResponseLanguageSchema,
  streamingEnabled: z.boolean(),
  thinkingEnabled: z.boolean(),
};

export const StoredMessageFormattingFieldSchemas = {
  actionsItalic: z.boolean(),
  quotesHighlighted: z.boolean(),
};
