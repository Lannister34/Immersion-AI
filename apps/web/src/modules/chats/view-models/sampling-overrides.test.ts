import { type ChatSamplingOverridesDto, ChatSamplingOverridesDtoSchema } from '@immersion/contracts/chats';
import { ReplyTokenLimitSchema } from '@immersion/contracts/fields';
import { ContextTrimStrategySchema } from '@immersion/contracts/settings';
import { describe, expect, it } from 'vitest';

import { numberLimitsOf } from '../../../shared/lib/schema-limits';
import { CONTEXT_TRIM_FIELD } from '../../settings';
import {
  countSamplingOverrides,
  createEmptySamplingDraft,
  type InheritedSampling,
  NUMERIC_SAMPLING_FIELDS,
  type NumericSamplingField,
  parseSamplingDraft,
  samplingDraftsEqual,
  stepSamplingValue,
  toSamplingDraft,
  toSamplingFieldViewModels,
} from './sampling-overrides';

const PRESET: InheritedSampling = {
  contextTrimStrategy: 'trim_middle',
  maxContextLength: 8192,
  maxTokens: 512,
  minP: 0.05,
  presencePenalty: 0,
  repeatPenalty: 1.1,
  repeatPenaltyRange: 2048,
  temperature: 0.8,
  topK: 40,
  topP: 0.95,
};

const EMPTY_OVERRIDES: ChatSamplingOverridesDto = {
  contextTrimStrategy: null,
  maxContextLength: null,
  maxTokens: null,
  minP: null,
  presencePenalty: null,
  repeatPenalty: null,
  repeatPenaltyRange: null,
  temperature: null,
  topK: null,
  topP: null,
};

const CHAT_NUMBER_SCHEMAS = { ...ChatSamplingOverridesDtoSchema.shape, maxTokens: ReplyTokenLimitSchema.options[0] };

function chatLimitsOf(field: NumericSamplingField) {
  return numberLimitsOf(CHAT_NUMBER_SCHEMAS[field.key]);
}

describe('chat sampling fields', () => {
  it('every numeric chat override has exactly one field', () => {
    const overrideKeys = Object.keys(ChatSamplingOverridesDtoSchema.shape).filter(
      (key) => key !== 'contextTrimStrategy',
    );
    const fieldKeys = NUMERIC_SAMPLING_FIELDS.map((field) => field.key);

    expect([...fieldKeys].sort()).toEqual([...overrideKeys].sort());
  });

  it('chat minimums come from the chat override schema', () => {
    const bounded = NUMERIC_SAMPLING_FIELDS.flatMap((field) => {
      const { minimum } = chatLimitsOf(field);
      return minimum === null ? [] : [{ field, minimum: String(minimum) }];
    });

    expect(bounded.map(({ field }) => field.key)).not.toHaveLength(0);
    for (const { field, minimum } of bounded) {
      const atMinimum = parseSamplingDraft({ ...createEmptySamplingDraft(), [field.key]: minimum });

      expect({ key: field.key, stepped: stepSamplingValue(field, minimum, -1, undefined) }).toEqual({
        key: field.key,
        stepped: minimum,
      });
      expect({ key: field.key, errors: atMinimum.errors }).toEqual({ key: field.key, errors: {} });
    }
  });

  it('a field the chat override schema keeps whole explains a fraction on its own row', () => {
    const wholeFields = NUMERIC_SAMPLING_FIELDS.filter((field) => chatLimitsOf(field).integer);

    expect(wholeFields.map((field) => field.key)).not.toHaveLength(0);
    for (const field of wholeFields) {
      const result = parseSamplingDraft({ ...createEmptySamplingDraft(), [field.key]: '1024.5' });

      expect({ key: field.key, errors: result.errors }).toEqual({
        key: field.key,
        errors: { [field.key]: 'Только целое число' },
      });
    }
  });

  it('the trim select offers exactly the strategies a chat can override with', () => {
    const offered = CONTEXT_TRIM_FIELD.options.map((option) => option.value);

    expect([...offered].sort()).toEqual([...ContextTrimStrategySchema.options].sort());
  });
});

describe('toSamplingDraft', () => {
  it('renders missing overrides as empty strings', () => {
    expect(toSamplingDraft(EMPTY_OVERRIDES)).toEqual(createEmptySamplingDraft());
  });

  it('round-trips every override through its own field', () => {
    const overrides: ChatSamplingOverridesDto = {
      contextTrimStrategy: 'trim_start',
      maxContextLength: 12_000,
      maxTokens: 600,
      minP: 0.03,
      presencePenalty: -0.4,
      repeatPenalty: 1.15,
      repeatPenaltyRange: 320,
      temperature: 0.72,
      topK: 45,
      topP: 0.93,
    };

    expect(parseSamplingDraft(toSamplingDraft(overrides))).toEqual({ errors: {}, overrides });
  });

  it('keeps existing overrides as editable text', () => {
    const draft = toSamplingDraft({
      ...EMPTY_OVERRIDES,
      contextTrimStrategy: 'trim_start',
      temperature: 0.7,
      topK: 40,
    });

    expect(draft.temperature).toBe('0.7');
    expect(draft.topK).toBe('40');
    expect(draft.contextTrimStrategy).toBe('trim_start');
    expect(draft.minP).toBe('');
  });
});

describe('toSamplingFieldViewModels', () => {
  function findRow(rows: ReturnType<typeof toSamplingFieldViewModels>, key: string) {
    const row = rows.find((candidate) => candidate.field.key === key);
    if (!row) {
      throw new Error(`Field is missing from the view model: ${key}`);
    }
    return row;
  }

  it('shows the preset value while the chat has no override of its own', () => {
    const rows = toSamplingFieldViewModels(createEmptySamplingDraft(), {}, PRESET);
    const temperature = findRow(rows, 'temperature');

    expect(temperature.isOverridden).toBe(false);
    expect(temperature.value).toBe('0.8');
    expect(temperature.inheritedText).toBe('0.8');
  });

  it('keeps the preset value visible for the undo hint after an override', () => {
    const rows = toSamplingFieldViewModels({ ...createEmptySamplingDraft(), temperature: '1.15' }, {}, PRESET);
    const temperature = findRow(rows, 'temperature');

    expect(temperature.isOverridden).toBe(true);
    expect(temperature.value).toBe('1.15');
    expect(temperature.inheritedText).toBe('0.8');
  });

  it('leaves the field empty when there is nothing to inherit yet', () => {
    const rows = toSamplingFieldViewModels(createEmptySamplingDraft(), {}, undefined);

    expect(findRow(rows, 'topK').value).toBe('');
  });

  it('carries the field error next to its own row', () => {
    const rows = toSamplingFieldViewModels(
      { ...createEmptySamplingDraft(), topK: '12.5' },
      { topK: 'Только целое число' },
      PRESET,
    );

    expect(findRow(rows, 'topK').error).toBe('Только целое число');
    expect(findRow(rows, 'topP').error).toBeUndefined();
  });
});

describe('stepSamplingValue', () => {
  const temperature = NUMERIC_SAMPLING_FIELDS.find((field) => field.key === 'temperature');
  const context = NUMERIC_SAMPLING_FIELDS.find((field) => field.key === 'maxContextLength');

  if (!temperature || !context) {
    throw new Error('Sampling fields are missing from the view model.');
  }

  it('steps from the value shown in the field', () => {
    expect(stepSamplingValue(temperature, '0.7', 1, 0.8)).toBe('0.75');
    expect(stepSamplingValue(temperature, '0.7', -1, 0.8)).toBe('0.65');
  });

  it('starts from the inherited value when the field is empty', () => {
    expect(stepSamplingValue(temperature, '', 1, 0.8)).toBe('0.85');
  });

  it('keeps the decimals of the step instead of float noise', () => {
    expect(stepSamplingValue(temperature, '1.15', 1, undefined)).toBe('1.2');
  });

  it('accepts a comma as the decimal separator', () => {
    expect(stepSamplingValue(temperature, '0,7', 1, undefined)).toBe('0.75');
  });

  it('stops at the field bounds', () => {
    expect(stepSamplingValue(temperature, '0', -1, undefined)).toBe('0');
    expect(stepSamplingValue(temperature, '2', 1, undefined)).toBe('2');
  });

  it('does not drag a value that is already above the practical range', () => {
    expect(stepSamplingValue(context, '65536', 1, undefined)).toBe('65536');
    expect(stepSamplingValue(context, '65536', -1, undefined)).toBe('65024');
  });
});

describe('parseSamplingDraft', () => {
  it('turns empty fields into inherited nulls', () => {
    expect(parseSamplingDraft(createEmptySamplingDraft())).toEqual({ errors: {}, overrides: EMPTY_OVERRIDES });
  });

  it('accepts a comma as the decimal separator', () => {
    const result = parseSamplingDraft({ ...createEmptySamplingDraft(), temperature: '0,85' });

    expect(result.overrides?.temperature).toBe(0.85);
  });

  it('rejects a fractional value for an integer field', () => {
    const result = parseSamplingDraft({ ...createEmptySamplingDraft(), topK: '12.5' });

    expect(result.overrides).toBeNull();
    expect(result.errors.topK).toBe('Только целое число');
  });

  it('rejects values below the field minimum', () => {
    const negative = parseSamplingDraft({ ...createEmptySamplingDraft(), temperature: '-1' });
    const zeroLength = parseSamplingDraft({ ...createEmptySamplingDraft(), maxTokens: '0' });

    expect(negative.errors.temperature).toBe('Не может быть отрицательным');
    expect(zeroLength.errors.maxTokens).toBe('Минимум 1');
  });

  it('rejects text that is not a number', () => {
    const result = parseSamplingDraft({ ...createEmptySamplingDraft(), topP: 'много' });

    expect(result.errors.topP).toBe('Введите число');
  });

  it('allows a negative presence penalty', () => {
    const result = parseSamplingDraft({ ...createEmptySamplingDraft(), presencePenalty: '-0.2' });

    expect(result.overrides?.presencePenalty).toBe(-0.2);
  });

  it('accepts a typed value above the practical ceiling of the step buttons', () => {
    const result = parseSamplingDraft({ ...createEmptySamplingDraft(), maxContextLength: '65536' });

    expect(result.overrides?.maxContextLength).toBe(65536);
  });

  it('a topP above 1 typed by hand is a field error, not a save', () => {
    const typed = { ...createEmptySamplingDraft(), temperature: '0.7' };

    expect(parseSamplingDraft({ ...typed, topP: '1' }).overrides).toMatchObject({ temperature: 0.7, topP: 1 });
    for (const topP of ['5', '1,01']) {
      expect(parseSamplingDraft({ ...typed, topP })).toEqual({
        errors: { topP: 'Недопустимое значение' },
        overrides: null,
      });
    }
  });

  it('marks every field above its limit, not only the first', () => {
    const result = parseSamplingDraft({ ...createEmptySamplingDraft(), temperature: '99', topK: '40', topP: '5' });

    expect(result).toEqual({
      errors: { temperature: 'Недопустимое значение', topP: 'Недопустимое значение' },
      overrides: null,
    });
  });

  it('accepts a context of 0, which a preset may hold too', () => {
    expect(
      parseSamplingDraft({ ...createEmptySamplingDraft(), maxContextLength: '0' }).overrides?.maxContextLength,
    ).toBe(0);
  });

  it('reports a value only the contract rejects as invalid on its own field', () => {
    const result = parseSamplingDraft({ ...createEmptySamplingDraft(), contextTrimStrategy: 'trim_end' });

    expect(result).toEqual({ errors: { contextTrimStrategy: 'Недопустимое значение' }, overrides: null });
  });
});

describe('samplingDraftsEqual', () => {
  it('ignores surrounding whitespace', () => {
    const left = { ...createEmptySamplingDraft(), temperature: '0.7' };
    const right = { ...createEmptySamplingDraft(), temperature: ' 0.7 ' };

    expect(samplingDraftsEqual(left, right)).toBe(true);
  });

  it('detects a changed field', () => {
    const left = { ...createEmptySamplingDraft(), temperature: '0.7' };
    const right = { ...createEmptySamplingDraft(), temperature: '0.8' };

    expect(samplingDraftsEqual(left, right)).toBe(false);
  });
});

describe('countSamplingOverrides', () => {
  it('counts only filled fields', () => {
    const draft = { ...createEmptySamplingDraft(), contextTrimStrategy: 'trim_start', temperature: '0.7', topK: '  ' };

    expect(countSamplingOverrides(draft)).toBe(2);
  });
});

describe('reply limit override', () => {
  it('round-trips no limit through the draft and the parser', () => {
    const draft = toSamplingDraft({ ...EMPTY_OVERRIDES, maxTokens: 'unlimited' });

    expect(draft.maxTokens).toBe('unlimited');
    expect(parseSamplingDraft(draft).overrides?.maxTokens).toBe('unlimited');
  });

  it('keeps a number, an empty field and no limit apart: limit, inherit, no limit', () => {
    const parse = (maxTokens: string) =>
      parseSamplingDraft({ ...createEmptySamplingDraft(), maxTokens }).overrides?.maxTokens;

    expect(parse('32256')).toBe(32_256);
    expect(parse('')).toBeNull();
    expect(parse('unlimited')).toBe('unlimited');
  });

  it('refuses a reply limit of 0 instead of reading it as no limit', () => {
    expect(parseSamplingDraft({ ...createEmptySamplingDraft(), maxTokens: '0' }).errors.maxTokens).toBe('Минимум 1');
  });

  it('shows an inherited no limit as an empty unlimited field and steps up from zero', () => {
    const inherited = {
      contextTrimStrategy: 'trim_middle',
      maxContextLength: 32_256,
      maxTokens: 'unlimited',
      minP: 0,
      presencePenalty: 0,
      repeatPenalty: 1,
      repeatPenaltyRange: 0,
      temperature: 1,
      topK: 0,
      topP: 1,
    } as const;
    const row = toSamplingFieldViewModels(createEmptySamplingDraft(), {}, inherited).find(
      (candidate) => candidate.field.key === 'maxTokens',
    );

    expect(row).toMatchObject({ inheritedText: 'без лимита', isOverridden: false, isUnlimited: true, value: '' });
    expect(row ? stepSamplingValue(row.field, row.value, 1, 'unlimited') : null).toBe('16');
  });
});
