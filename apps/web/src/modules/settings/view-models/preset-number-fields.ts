import { ReplyTokenLimitSchema } from '@immersion/contracts/common';
import { SamplerPresetInputSchema } from '@immersion/contracts/settings';

import { type NumberLimits, numberLimitsOf } from '../../../shared/lib/schema-limits';
import {
  SAMPLER_PARAMETER_FIELDS,
  type SamplerParameterField,
  type SamplerParameterKey,
} from './sampler-parameter-fields';

export type SamplerNumberKey = Exclude<SamplerParameterKey, 'maxTokens'>;

export interface PresetNumberField<TKey extends SamplerParameterKey = SamplerParameterKey>
  extends SamplerParameterField {
  key: TKey;
  limits: NumberLimits;
}

const PRESET_NUMBER_SCHEMAS = { ...SamplerPresetInputSchema.shape, maxTokens: ReplyTokenLimitSchema.options[0] };

const PRESET_NUMBER_FIELDS: readonly PresetNumberField[] = SAMPLER_PARAMETER_FIELDS.map((field) => ({
  ...field,
  limits: numberLimitsOf(PRESET_NUMBER_SCHEMAS[field.key]),
}));

function isSamplerNumberField(field: PresetNumberField): field is PresetNumberField<SamplerNumberKey> {
  return field.key !== 'maxTokens';
}

function isReplyLimitField(field: PresetNumberField): field is PresetNumberField<'maxTokens'> {
  return field.key === 'maxTokens';
}

function replyLimitFieldOf(fields: readonly PresetNumberField[]): PresetNumberField<'maxTokens'> {
  const field = fields.find(isReplyLimitField);
  if (!field) throw new TypeError('The sampler parameter catalog has no maxTokens entry.');
  return field;
}

export const SAMPLER_NUMBER_FIELDS: readonly PresetNumberField<SamplerNumberKey>[] =
  PRESET_NUMBER_FIELDS.filter(isSamplerNumberField);

export const REPLY_LIMIT_NUMBER_FIELD: PresetNumberField<'maxTokens'> = replyLimitFieldOf(PRESET_NUMBER_FIELDS);
