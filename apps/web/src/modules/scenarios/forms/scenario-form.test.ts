import type { ScenarioDetailDto } from '@immersion/contracts/scenarios';
import { describe, expect, it } from 'vitest';

import { describeZodIssue } from '../../../shared/forms/zod-issue-message';
import { type ScenarioFormValues, scenarioFormSchema } from './scenario-form';
import { toScenarioFormValues } from './scenario-form-values';

const DETAIL: ScenarioDetailDto = {
  concept: 'Туман над причалом',
  content: '  Ночь, пустая гавань.\n',
  createdAt: null,
  firstMessage: 'Звонит рында.{{/if}}',
  id: 'gavan-noch',
  name: 'Ночная гавань',
  tags: ['нуар', 'ночь'],
  updatedAt: '2026-10-02T09:00:00.000Z',
};

function fieldErrors(changes: Partial<ScenarioFormValues>): [string, string][] {
  const parsed = scenarioFormSchema.safeParse({ ...toScenarioFormValues(DETAIL), ...changes }, { reportInput: true });
  return (parsed.error?.issues ?? []).map((issue) => [String(issue.path[0]), describeZodIssue(issue)]);
}

describe('scenario form', () => {
  it('a scenario round-trips through form values', () => {
    expect(scenarioFormSchema.parse(toScenarioFormValues(DETAIL))).toEqual({
      concept: DETAIL.concept,
      content: DETAIL.content,
      firstMessage: DETAIL.firstMessage,
      name: DETAIL.name,
      tags: DETAIL.tags,
    });
  });

  it('a new scenario starts with every field empty', () => {
    expect(toScenarioFormValues(null)).toEqual({ concept: '', content: '', firstMessage: '', name: '', tagsText: '' });
  });

  it('text that only adds spaces gives the command of the saved scenario', () => {
    const saved = toScenarioFormValues(DETAIL);
    const spaced = {
      ...saved,
      concept: ` ${saved.concept} `,
      firstMessage: ` ${saved.firstMessage}\n`,
      name: `${saved.name} `,
      tagsText: 'нуар,ночь,',
    };

    expect(scenarioFormSchema.parse(spaced)).toEqual(scenarioFormSchema.parse(saved));
  });

  it('more than 50 tags is a tag field error', () => {
    expect(fieldErrors({ tagsText: Array.from({ length: 51 }, (_, index) => `тег${index}`).join(',') })).toEqual([
      ['tagsText', 'Не больше 50 элементов'],
    ]);
  });

  it('a tag of 61 characters is a tag field error', () => {
    expect(fieldErrors({ tagsText: `нуар, ${'ё'.repeat(61)}` })).toEqual([['tagsText', 'Не длиннее 60 символов']]);
  });

  it('a blank name and a scene over the limit are errors of their fields', () => {
    expect(fieldErrors({ content: 'ж'.repeat(20_001), name: ' ' })).toEqual([
      ['content', 'Не длиннее 20000 символов'],
      ['name', 'Заполните поле'],
    ]);
  });
});
