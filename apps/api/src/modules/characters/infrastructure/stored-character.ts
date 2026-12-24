import type { CharacterCardSummary, CharacterFields, CharacterRecord } from '../application/character-card-store.js';
import { baseNameOf } from './character-file-names.js';

export interface StoredCharacter {
  createdAt?: unknown;
  description?: unknown;
  example_dialogue?: unknown;
  exampleDialogue?: unknown;
  first_message?: unknown;
  firstMessage?: unknown;
  name?: unknown;
  personality?: unknown;
  scenario?: unknown;
  system_prompt?: unknown;
  systemPrompt?: unknown;
  tags?: unknown;
  updatedAt?: unknown;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  for (const entry of value) {
    if (typeof entry === 'string' && entry.trim().length > 0) items.push(entry.trim());
  }
  return items;
}

export function storedCreatedAtOf(stored: StoredCharacter | null): string | null {
  return asString(stored?.createdAt);
}

export function toCharacterCardSummary(
  id: string,
  stored: StoredCharacter | null,
  fallbackUpdatedAt: string,
): CharacterCardSummary {
  return {
    id,
    name: asString(stored?.name) ?? baseNameOf(id),
    updatedAt: asString(stored?.updatedAt) ?? fallbackUpdatedAt,
  };
}

export function toCharacterRecord(id: string, stored: StoredCharacter, fallbackUpdatedAt: string): CharacterRecord {
  return {
    ...toCharacterCardSummary(id, stored, fallbackUpdatedAt),
    createdAt: storedCreatedAtOf(stored),
    description: asString(stored.description) ?? '',
    exampleDialogue: asString(stored.exampleDialogue ?? stored.example_dialogue) ?? '',
    firstMessage: asString(stored.firstMessage ?? stored.first_message) ?? '',
    personality: asString(stored.personality) ?? '',
    scenario: asString(stored.scenario) ?? '',
    systemPrompt: asString(stored.systemPrompt ?? stored.system_prompt) ?? '',
    tags: asStringArray(stored.tags),
  };
}

export function toStoredCharacter(fields: CharacterFields, createdAt: string, updatedAt: string): StoredCharacter {
  return {
    name: fields.name,
    description: fields.description,
    personality: fields.personality,
    scenario: fields.scenario,
    first_message: fields.firstMessage,
    example_dialogue: fields.exampleDialogue,
    system_prompt: fields.systemPrompt,
    tags: fields.tags,
    createdAt,
    updatedAt,
  };
}
