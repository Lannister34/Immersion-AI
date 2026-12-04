import { describe, expect, it } from 'vitest';

import { type PresetNumberField, REPLY_LIMIT_NUMBER_FIELD, SAMPLER_NUMBER_FIELDS } from './preset-number-fields';
import { stepPresetNumber } from './step-preset-number';

function numberField(key: string): PresetNumberField {
  const field = [...SAMPLER_NUMBER_FIELDS, REPLY_LIMIT_NUMBER_FIELD].find((candidate) => candidate.key === key);
  if (!field) throw new Error(`No field ${key}`);
  return field;
}

describe('stepPresetNumber', () => {
  it('steps by the catalog step without float noise and keeps finer user precision', () => {
    expect(stepPresetNumber(numberField('temperature'), '0.72', 1)).toBe('0.77');
    expect(stepPresetNumber(numberField('topP'), '0,9', -1)).toBe('0.89');
    expect(stepPresetNumber(numberField('minP'), '0.025', 1)).toBe('0.035');
  });

  it('stops at the catalog ceiling going up but leaves a value already above it', () => {
    expect(stepPresetNumber(numberField('temperature'), '2', 1)).toBe('2');
    expect(stepPresetNumber(numberField('temperature'), '3', 1)).toBe('3');
  });

  it('never steps past the contract bounds', () => {
    expect(stepPresetNumber(numberField('topP'), '1', 1)).toBe('1');
    expect(stepPresetNumber(numberField('topK'), '0', -1)).toBe('0');
    expect(stepPresetNumber(numberField('maxTokens'), '1', -1)).toBe('1');
  });

  it('starts an empty or invalid field from the contract minimum', () => {
    expect(stepPresetNumber(numberField('repeatPenaltyRange'), '', 1)).toBe('32');
    expect(stepPresetNumber(numberField('maxTokens'), 'abc', 1)).toBe('17');
  });
});
