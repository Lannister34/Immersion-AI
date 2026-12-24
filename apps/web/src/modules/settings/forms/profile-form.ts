import {
  MessageFormattingSchema,
  type ResponseLanguage,
  type UpdateSettingsProfileCommand,
  UpdateSettingsProfileCommandSchema,
} from '@immersion/contracts/settings';
import { z } from 'zod';

export interface ProfileFormValues {
  actionsItalic: boolean;
  quotesHighlighted: boolean;
  responseLanguage: ResponseLanguage;
  streamingEnabled: boolean;
  systemPromptTemplate: string;
  thinkingEnabled: boolean;
  userName: string;
  userPersona: string;
}

export const profileFormSchema: z.ZodType<UpdateSettingsProfileCommand, ProfileFormValues> = z
  .object({
    ...UpdateSettingsProfileCommandSchema.omit({ messageFormatting: true }).shape,
    ...MessageFormattingSchema.shape,
  })
  .transform(({ actionsItalic, quotesHighlighted, ...profile }) => ({
    ...profile,
    messageFormatting: { actionsItalic, quotesHighlighted },
  }));
