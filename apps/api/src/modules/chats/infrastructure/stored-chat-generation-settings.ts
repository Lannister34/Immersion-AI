import { StoredObjectSchema } from '../../../platform/storage/stored-object-schema.js';
import { STORED_SAMPLING_KEYS } from '../../settings/index.js';
import {
  type ChatGenerationSettingsRecord,
  type ChatSamplingOverridesRecord,
  type ChatSystemPromptOriginRecord,
  createDefaultChatGenerationSettings,
  createDefaultChatSamplingOverrides,
} from '../domain/chat-records.js';
import {
  StoredChatGenerationTextsSchema,
  StoredChatSamplingOverridesSchema,
} from './stored-chat-generation-settings-schema.js';
import { parseStoredSystemPromptOrigin, serializeSystemPromptOrigin } from './stored-system-prompt-origin.js';

export interface DecodedChatGenerationSettings {
  readonly settings: ChatGenerationSettingsRecord;
  readonly degradedKeys: readonly string[];
}

const SETTINGS_KEY = 'generation_settings';
const SAMPLING_KEY = `${SETTINGS_KEY}.sampling`;
const SAMPLING_KEY_PAIRS = Object.entries(STORED_SAMPLING_KEYS);

function isStoredValue(value: unknown): boolean {
  return value !== null && value !== undefined;
}

function readStoredObject(value: unknown): Readonly<Record<string, unknown>> | null {
  const parsed = StoredObjectSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
}

function decodeSampling(value: unknown, degradedKeys: string[]): ChatSamplingOverridesRecord {
  if (!isStoredValue(value)) return createDefaultChatSamplingOverrides();

  const stored = readStoredObject(value);

  if (stored === null) {
    degradedKeys.push(SAMPLING_KEY);
    return createDefaultChatSamplingOverrides();
  }

  const sampling = StoredChatSamplingOverridesSchema.parse(
    Object.fromEntries(SAMPLING_KEY_PAIRS.map(([key, storedKey]) => [key, stored[storedKey]])),
  );
  const decoded = new Map(Object.entries(sampling));

  for (const [key, storedKey] of SAMPLING_KEY_PAIRS) {
    if (decoded.get(key) === null && isStoredValue(stored[storedKey])) {
      degradedKeys.push(`${SAMPLING_KEY}.${storedKey}`);
    }
  }

  return sampling;
}

function decodeSystemPromptOrigin(
  systemPrompt: string | null,
  value: unknown,
  degradedKeys: string[],
): ChatSystemPromptOriginRecord | null {
  if (systemPrompt === null) return null;

  const origin = parseStoredSystemPromptOrigin(value);

  if (origin === null && isStoredValue(value)) degradedKeys.push(`${SETTINGS_KEY}.system_prompt_origin`);

  return origin;
}

export function decodeStoredChatGenerationSettings(value: unknown): DecodedChatGenerationSettings {
  if (!isStoredValue(value)) return { settings: createDefaultChatGenerationSettings(), degradedKeys: [] };

  const stored = readStoredObject(value);

  if (stored === null) return { settings: createDefaultChatGenerationSettings(), degradedKeys: [SETTINGS_KEY] };

  const degradedKeys: string[] = [];
  const texts = StoredChatGenerationTextsSchema.parse(stored);

  for (const [key, text] of Object.entries(texts)) {
    if (text === null && isStoredValue(stored[key])) degradedKeys.push(`${SETTINGS_KEY}.${key}`);
  }

  const sampling = decodeSampling(stored.sampling, degradedKeys);
  const systemPromptOrigin = decodeSystemPromptOrigin(texts.system_prompt, stored.system_prompt_origin, degradedKeys);

  return {
    settings: {
      additionalInstructions: texts.additional_instructions,
      samplerPresetId: texts.sampler_preset_id,
      sampling,
      systemPrompt: texts.system_prompt,
      systemPromptOrigin,
    },
    degradedKeys,
  };
}

export function encodeStoredChatGenerationSettings(
  settings: ChatGenerationSettingsRecord,
  stored?: unknown,
): Record<string, unknown> {
  const storedSettings = readStoredObject(stored) ?? {};
  const overrides = new Map(Object.entries(settings.sampling));

  return {
    ...storedSettings,
    additional_instructions: settings.additionalInstructions,
    sampler_preset_id: settings.samplerPresetId,
    sampling: {
      ...readStoredObject(storedSettings.sampling),
      ...Object.fromEntries(SAMPLING_KEY_PAIRS.map(([key, storedKey]) => [storedKey, overrides.get(key) ?? null])),
    },
    system_prompt: settings.systemPrompt,
    system_prompt_origin: serializeSystemPromptOrigin(settings.systemPromptOrigin),
  };
}
