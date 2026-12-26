import { type SaveScenarioCommand, SaveScenarioCommandSchema } from '@immersion/contracts/scenarios';
import { z } from 'zod';

import { parseCommaList } from '../../../shared/lib/comma-list';

export interface ScenarioFormValues {
  concept: string;
  content: string;
  firstMessage: string;
  name: string;
  tagsText: string;
}

const FIELDS = SaveScenarioCommandSchema.shape;

export const scenarioFormSchema: z.ZodType<SaveScenarioCommand, ScenarioFormValues> = z
  .object({
    concept: z.string().trim().pipe(FIELDS.concept.unwrap()),
    content: FIELDS.content.unwrap(),
    firstMessage: FIELDS.firstMessage.unwrap(),
    name: FIELDS.name,
    tagsText: z.string().transform(parseCommaList).pipe(FIELDS.tags.unwrap()),
  })
  .transform(({ tagsText, ...fields }) => ({ ...fields, tags: tagsText }));
