import { z } from 'zod';

import { ImportFileCommandSchema } from '../fields/import-file.js';
import { SCENARIO_FIELD_MAX_LENGTH } from '../fields/library-limits.js';
import { TagListSchema } from '../fields/tag-list.js';
import { createFileIdSchema } from '../file-ids/file-id-schema.js';

export const ScenarioIdSchema = createFileIdSchema('Scenario id');
export type ScenarioId = z.infer<typeof ScenarioIdSchema>;

export const ScenarioSummaryDtoSchema = z.object({
  concept: z.string().nullable(),
  createdAt: z.string().nullable(),
  id: ScenarioIdSchema,
  name: z.string().min(1),
  preview: z.string().nullable(),
  tags: z.array(z.string()),
  updatedAt: z.string().min(1),
});
export type ScenarioSummaryDto = z.infer<typeof ScenarioSummaryDtoSchema>;

export const ScenarioListResponseSchema = z.object({
  items: z.array(ScenarioSummaryDtoSchema),
});
export type ScenarioListResponse = z.infer<typeof ScenarioListResponseSchema>;

export const ScenarioDetailDtoSchema = z.object({
  concept: z.string(),
  content: z.string(),
  createdAt: z.string().nullable(),
  firstMessage: z.string(),
  id: ScenarioIdSchema,
  name: z.string().min(1),
  tags: z.array(z.string()),
  updatedAt: z.string().min(1),
});
export type ScenarioDetailDto = z.infer<typeof ScenarioDetailDtoSchema>;

export const ScenarioDetailResponseSchema = z.object({
  scenario: ScenarioDetailDtoSchema,
});
export type ScenarioDetailResponse = z.infer<typeof ScenarioDetailResponseSchema>;

export const SaveScenarioCommandSchema = z.object({
  concept: z.string().max(SCENARIO_FIELD_MAX_LENGTH.concept).default(''),
  content: z.string().max(SCENARIO_FIELD_MAX_LENGTH.content).default(''),
  firstMessage: z.string().trim().max(SCENARIO_FIELD_MAX_LENGTH.firstMessage).default(''),
  name: z.string().trim().min(1).max(SCENARIO_FIELD_MAX_LENGTH.name),
  tags: TagListSchema.default([]),
});
export type SaveScenarioCommand = z.infer<typeof SaveScenarioCommandSchema>;

export const ImportScenarioCommandSchema = ImportFileCommandSchema;
export type ImportScenarioCommand = z.infer<typeof ImportScenarioCommandSchema>;
