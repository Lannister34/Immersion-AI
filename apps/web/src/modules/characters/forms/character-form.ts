import { type SaveCharacterCommand, SaveCharacterCommandSchema } from '@immersion/contracts/characters';
import { z } from 'zod';

import { parseCommaList } from '../../../shared/lib/comma-list';

export interface CharacterFormValues {
  description: string;
  exampleDialogue: string;
  firstMessage: string;
  name: string;
  personality: string;
  scenario: string;
  systemPrompt: string;
  tagsText: string;
}

const FIELDS = SaveCharacterCommandSchema.shape;

export const characterFormSchema: z.ZodType<SaveCharacterCommand, CharacterFormValues> = z
  .object({
    description: FIELDS.description.unwrap(),
    exampleDialogue: FIELDS.exampleDialogue.unwrap(),
    firstMessage: FIELDS.firstMessage.unwrap(),
    name: FIELDS.name,
    personality: FIELDS.personality.unwrap(),
    scenario: FIELDS.scenario.unwrap(),
    systemPrompt: FIELDS.systemPrompt.unwrap(),
    tagsText: z.string().transform(parseCommaList).pipe(FIELDS.tags.unwrap()),
  })
  .transform(({ tagsText, ...fields }) => ({ ...fields, tags: tagsText }));
