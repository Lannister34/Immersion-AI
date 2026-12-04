import { LIBRARY_PROMPT_TEXT_MAX_LENGTH } from '@immersion/contracts/prompt-library';

export interface StoredLibraryPrompt {
  readonly createdAt: string | null;
  readonly extraFields: Readonly<Record<string, unknown>>;
  readonly keepWorldNotes: boolean;
  readonly name: string | null;
  readonly text: string;
  readonly updatedAt: string | null;
}

export interface StoredLibraryPromptFields {
  readonly createdAt: string;
  readonly keepWorldNotes: boolean;
  readonly name: string;
  readonly text: string;
  readonly updatedAt: string;
}

const OWN_FIELDS = new Set(['createdAt', 'keepWorldNotes', 'name', 'text', 'updatedAt']);

function nonBlankString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
}

export function parseStoredLibraryPrompt(raw: string): StoredLibraryPrompt | null {
  const record = parseJsonObject(raw);
  if (!record) return null;

  const { text } = record;
  if (typeof text !== 'string' || text.trim().length === 0 || text.length > LIBRARY_PROMPT_TEXT_MAX_LENGTH) {
    return null;
  }

  return {
    createdAt: nonBlankString(record.createdAt),
    extraFields: Object.fromEntries(Object.entries(record).filter(([key]) => !OWN_FIELDS.has(key))),
    keepWorldNotes: record.keepWorldNotes === true,
    name: nonBlankString(record.name),
    text,
    updatedAt: nonBlankString(record.updatedAt),
  };
}

export function toStoredLibraryPromptPayload(
  fields: StoredLibraryPromptFields,
  extraFields: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    ...extraFields,
    name: fields.name,
    text: fields.text,
    ...(fields.keepWorldNotes ? { keepWorldNotes: true } : {}),
    createdAt: fields.createdAt,
    updatedAt: fields.updatedAt,
  };
}
