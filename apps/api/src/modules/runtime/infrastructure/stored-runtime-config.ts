import type { RuntimeConfigCommand, RuntimeConfigSnapshot } from '@immersion/contracts/runtime';
import type { z } from 'zod';

import type { IgnoredField } from '../../../platform/storage/ignored-field.js';
import { readStoredField } from '../../../platform/storage/read-stored-field.js';
import { storedObjectOrEmpty } from '../../../platform/storage/stored-object-or-empty.js';
import { StoredObjectSchema } from '../../../platform/storage/stored-object-schema.js';
import type { UserSettingsRecord } from '../../settings/index.js';
import { DEFAULT_RUNTIME_SETTINGS } from '../domain/runtime-config-defaults.js';
import { StoredRuntimeConfigFieldSchemas as fields } from './stored-runtime-config-schema.js';

export interface DecodedRuntimeConfig {
  readonly config: RuntimeConfigSnapshot;
  readonly ignoredFields: readonly IgnoredField[];
}

const SECTION = 'llmServerConfig';
const FIELD_NAMES: ReadonlySet<string> = new Set(Object.keys(fields));

function decodeModelsDirs(stored: unknown, defaultModelsDir: string, ignoredFields: IgnoredField[]): string[] {
  const field = `${SECTION}.modelsDirs`;

  if (!Array.isArray(stored)) {
    if (stored !== undefined) ignoredFields.push(field);

    return [defaultModelsDir];
  }

  return stored.flatMap((entry: unknown, index) => {
    const parsed = fields.modelsDirs.element.safeParse(entry);

    if (parsed.success) return [parsed.data];

    ignoredFields.push({ path: `${field}.${index}`, entry });

    return [];
  });
}

export function decodeRuntimeConfig(document: UserSettingsRecord, defaultModelsDir: string): DecodedRuntimeConfig {
  const ignoredFields: IgnoredField[] = [];
  const stored = readStoredField(StoredObjectSchema, document[SECTION], SECTION, ignoredFields) ?? {};
  const read = <T>(schema: z.ZodType<T>, key: keyof RuntimeConfigSnapshot, fallback: T): T =>
    readStoredField(schema, stored[key], `${SECTION}.${key}`, ignoredFields) ?? fallback;
  const config: RuntimeConfigSnapshot = {
    modelsDirs: decodeModelsDirs(stored.modelsDirs, defaultModelsDir, ignoredFields),
    port: read(fields.port, 'port', DEFAULT_RUNTIME_SETTINGS.port),
    gpuLayers: read(fields.gpuLayers, 'gpuLayers', DEFAULT_RUNTIME_SETTINGS.gpuLayers),
    contextSize: read(fields.contextSize, 'contextSize', DEFAULT_RUNTIME_SETTINGS.contextSize),
    flashAttention: read(fields.flashAttention, 'flashAttention', DEFAULT_RUNTIME_SETTINGS.flashAttention),
    threads: read(fields.threads, 'threads', DEFAULT_RUNTIME_SETTINGS.threads),
  };

  for (const key of Object.keys(stored)) {
    if (!FIELD_NAMES.has(key)) ignoredFields.push(`${SECTION}.${key}`);
  }

  return { config, ignoredFields };
}

export function mergeRuntimeConfig(patch: RuntimeConfigCommand, document: UserSettingsRecord): UserSettingsRecord {
  if (Object.keys(patch).length === 0) return document;

  return { ...document, [SECTION]: { ...storedObjectOrEmpty(document[SECTION]), ...patch } };
}
