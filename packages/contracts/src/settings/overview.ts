import { z } from 'zod';

import { SamplingParametersSchema } from './sampling.js';

export const ResponseLanguageSchema = z.enum(['ru', 'en', 'none']);
export type ResponseLanguage = z.infer<typeof ResponseLanguageSchema>;

export const MessageFormattingSchema = z.object({
  actionsItalic: z.boolean(),
  quotesHighlighted: z.boolean(),
});
export type MessageFormatting = z.infer<typeof MessageFormattingSchema>;

export const SettingsProfileSchema = z.object({
  userName: z.string(),
  userPersona: z.string(),
  systemPromptTemplate: z.string(),
  responseLanguage: ResponseLanguageSchema,
  streamingEnabled: z.boolean(),
  thinkingEnabled: z.boolean(),
  messageFormatting: MessageFormattingSchema,
});
export type SettingsProfile = z.infer<typeof SettingsProfileSchema>;

export const SamplerPresetSummarySchema = SamplingParametersSchema.extend({
  id: z.string(),
  name: z.string(),
});
export type SamplerPresetSummary = z.infer<typeof SamplerPresetSummarySchema>;

export const ModelPresetBindingDtoSchema = z.object({
  modelName: z.string().min(1),
  presetId: z.string().min(1),
});
export type ModelPresetBindingDto = z.infer<typeof ModelPresetBindingDtoSchema>;

export const SettingsSamplerOverviewSchema = z.object({
  activePresetId: z.string(),
  modelBindings: z.array(ModelPresetBindingDtoSchema),
  presets: z.array(SamplerPresetSummarySchema),
  modelBindingCount: z.number().int().nonnegative(),
});
export type SettingsSamplerOverview = z.infer<typeof SettingsSamplerOverviewSchema>;

export const SettingsOverviewResponseSchema = z.object({
  profile: SettingsProfileSchema,
  sampler: SettingsSamplerOverviewSchema,
});

export type SettingsOverviewResponse = z.infer<typeof SettingsOverviewResponseSchema>;

export const UpdateSettingsProfileCommandSchema = z.object({
  userName: z.string().trim().min(1).max(120),
  userPersona: z.string().max(20_000),
  systemPromptTemplate: z.string().max(20_000),
  responseLanguage: ResponseLanguageSchema,
  streamingEnabled: z.boolean(),
  thinkingEnabled: z.boolean(),
  messageFormatting: MessageFormattingSchema,
});

export type UpdateSettingsProfileCommand = z.infer<typeof UpdateSettingsProfileCommandSchema>;

export const UpdateSettingsProfileResponseSchema = z.object({
  profile: SettingsProfileSchema,
});

export type UpdateSettingsProfileResponse = z.infer<typeof UpdateSettingsProfileResponseSchema>;

export const SamplerPresetInputSchema = SamplingParametersSchema.extend({
  name: z.string().trim().min(1).max(120),
});

export type SamplerPresetInput = z.infer<typeof SamplerPresetInputSchema>;

export const CreateSamplerPresetCommandSchema = SamplerPresetInputSchema;
export type CreateSamplerPresetCommand = z.infer<typeof CreateSamplerPresetCommandSchema>;

export const UpdateSamplerPresetCommandSchema = SamplerPresetInputSchema;
export type UpdateSamplerPresetCommand = z.infer<typeof UpdateSamplerPresetCommandSchema>;

export const SamplerPresetMutationResponseSchema = z.object({
  preset: SamplerPresetSummarySchema,
  sampler: SettingsSamplerOverviewSchema,
});

export type SamplerPresetMutationResponse = z.infer<typeof SamplerPresetMutationResponseSchema>;

export const DeleteSamplerPresetResponseSchema = z.object({
  sampler: SettingsSamplerOverviewSchema,
});

export type DeleteSamplerPresetResponse = z.infer<typeof DeleteSamplerPresetResponseSchema>;

export const SetActiveSamplerPresetCommandSchema = z.object({
  presetId: z.string().min(1),
});

export type SetActiveSamplerPresetCommand = z.infer<typeof SetActiveSamplerPresetCommandSchema>;

export const SetActiveSamplerPresetResponseSchema = z.object({
  sampler: SettingsSamplerOverviewSchema,
});

export type SetActiveSamplerPresetResponse = z.infer<typeof SetActiveSamplerPresetResponseSchema>;

export const UpsertModelBindingCommandSchema = z.object({
  presetId: z.string().min(1),
});

export type UpsertModelBindingCommand = z.infer<typeof UpsertModelBindingCommandSchema>;

export const ModelBindingMutationResponseSchema = z.object({
  sampler: SettingsSamplerOverviewSchema,
});

export type ModelBindingMutationResponse = z.infer<typeof ModelBindingMutationResponseSchema>;
