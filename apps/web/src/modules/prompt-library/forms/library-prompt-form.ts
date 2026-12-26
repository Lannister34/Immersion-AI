import { type CreateLibraryPromptCommand, CreateLibraryPromptCommandSchema } from '@immersion/contracts/prompt-library';
import { z } from 'zod';

export interface LibraryPromptFormValues {
  keepWorldNotes: boolean;
  name: string;
  text: string;
}

const FIELDS = CreateLibraryPromptCommandSchema.shape;

export const libraryPromptFormSchema: z.ZodType<CreateLibraryPromptCommand, LibraryPromptFormValues> = z.object({
  keepWorldNotes: FIELDS.keepWorldNotes.unwrap(),
  name: FIELDS.name,
  text: z
    .string()
    .refine((text) => text.trim().length > 0, 'Заполните поле')
    .pipe(FIELDS.text),
});
