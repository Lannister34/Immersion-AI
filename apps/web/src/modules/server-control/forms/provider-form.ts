import {
  type PatchProviderSettingsCommand,
  PatchProviderSettingsCommandSchema,
  ProviderApiKeyInputSchema,
  ProviderApiKeyTextSchema,
} from '@immersion/contracts/providers';
import { z } from 'zod';

import { type ProviderKeyDraft, toProviderKeyChange } from './provider-key-change';

export interface ProviderFormValues extends ProviderKeyDraft {
  model: string;
  url: string;
}

export type ProviderConfigPatch = NonNullable<PatchProviderSettingsCommand['config']>;

const CONFIG_FIELDS = PatchProviderSettingsCommandSchema.shape.config.unwrap().shape;

const newApiKeySchema = z
  .string()
  .superRefine((text, context) => {
    const issue = ProviderApiKeyTextSchema.safeParse(text).error?.issues[0];
    if (issue) context.addIssue({ code: 'custom', message: issue.message });
  })
  .pipe(ProviderApiKeyInputSchema);

export const providerFormSchema: z.ZodType<ProviderConfigPatch, ProviderFormValues> = z
  .object({
    clearApiKey: z.boolean(),
    model: CONFIG_FIELDS.model.unwrap(),
    newApiKey: newApiKeySchema,
    url: CONFIG_FIELDS.url
      .unwrap()
      .refine((url) => URL.canParse(url), 'Введите полный адрес вместе со схемой, например http://127.0.0.1:5001'),
  })
  .transform(({ clearApiKey, model, newApiKey, url }) => ({
    model,
    url,
    ...toProviderKeyChange({ clearApiKey, newApiKey }),
  }));
