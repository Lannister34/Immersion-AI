import type { ScenarioDetailDto, ScenarioSummaryDto } from '@immersion/contracts/scenarios';

import type { ScenarioRecord } from './scenario-store.js';

const PREVIEW_MAX_CODE_POINTS = 240;

function previewOf({ concept, content }: ScenarioRecord): string {
  return concept || Array.from(content).slice(0, PREVIEW_MAX_CODE_POINTS).join('');
}

export function toScenarioSummaryDto(record: ScenarioRecord): ScenarioSummaryDto {
  return {
    concept: record.concept || null,
    createdAt: record.createdAt,
    id: record.id,
    name: record.name,
    preview: previewOf(record) || null,
    tags: record.tags,
    updatedAt: record.updatedAt,
  };
}

export function toScenarioDetailDto(record: ScenarioRecord): ScenarioDetailDto {
  return {
    concept: record.concept,
    content: record.content,
    createdAt: record.createdAt,
    firstMessage: record.firstMessage,
    id: record.id,
    name: record.name,
    tags: record.tags,
    updatedAt: record.updatedAt,
  };
}
