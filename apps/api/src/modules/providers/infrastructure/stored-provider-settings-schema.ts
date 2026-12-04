import { ProviderModeSchema, ProviderTypeSchema } from '@immersion/contracts/providers';
import { z } from 'zod';

export const StoredObjectSchema = z.record(z.string(), z.unknown());

export const StoredBackendModeSchema = ProviderModeSchema;

export const StoredActiveProviderSchema = ProviderTypeSchema;

export const StoredProviderTextSchema = z.string();

export const StoredConnectionPresetsSchema = z.array(z.unknown());

export const StoredConnectionPresetSchema = z.object({
  id: z.string().min(1).optional(),
  provider: ProviderTypeSchema.optional(),
  url: z.string().min(1).optional(),
  apiKey: z.string().optional(),
  model: z.string().optional(),
});
export type StoredConnectionPreset = z.infer<typeof StoredConnectionPresetSchema>;
