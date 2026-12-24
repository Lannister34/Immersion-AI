import { z } from 'zod';

const CardTextSchema = z.string().optional().catch(undefined);

const CharacterCardDataSchema = z.looseObject({
  description: CardTextSchema,
  example_dialogue: CardTextSchema,
  first_mes: CardTextSchema,
  first_message: CardTextSchema,
  mes_example: CardTextSchema,
  name: CardTextSchema,
  personality: CardTextSchema,
  scenario: CardTextSchema,
  system_prompt: CardTextSchema,
  tags: z.array(z.unknown()).optional().catch(undefined),
});

export const CharacterCardPayloadSchema = CharacterCardDataSchema.extend({
  data: CharacterCardDataSchema.optional().catch(undefined),
});

export type CharacterCardData = z.infer<typeof CharacterCardDataSchema>;
