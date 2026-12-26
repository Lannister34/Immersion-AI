import type { StoredDocument } from '../../../platform/storage/json-file-collection.js';
import { nonBlankText } from '../../../platform/storage/non-blank-text.js';
import { storedDocumentName } from '../../../platform/storage/stored-document-name.js';
import { trimmedTexts } from '../../../platform/storage/trimmed-texts.js';
import type { CharacterFields, CharacterRecord } from '../application/character-card-store.js';
import type { StoredCharacter } from './stored-character-schema.js';

const DROPPED_ALIASES = { exampleDialogue: undefined, firstMessage: undefined, systemPrompt: undefined };

export function toCharacterFields(id: string, stored: StoredCharacter): CharacterFields {
  return {
    description: nonBlankText(stored.description) ?? '',
    exampleDialogue: nonBlankText(stored.exampleDialogue ?? stored.example_dialogue) ?? '',
    firstMessage: nonBlankText(stored.firstMessage ?? stored.first_message) ?? '',
    name: storedDocumentName(id, stored.name),
    personality: nonBlankText(stored.personality) ?? '',
    scenario: nonBlankText(stored.scenario) ?? '',
    systemPrompt: nonBlankText(stored.systemPrompt ?? stored.system_prompt) ?? '',
    tags: trimmedTexts(stored.tags ?? []),
  };
}

export function toCharacterRecord({
  createdAt,
  id,
  stored,
  updatedAt,
}: StoredDocument<StoredCharacter>): CharacterRecord {
  return { ...toCharacterFields(id, stored), createdAt, id, updatedAt };
}

export function toStoredCharacter({
  description,
  exampleDialogue,
  firstMessage,
  name,
  personality,
  scenario,
  systemPrompt,
  tags,
}: CharacterFields): Record<string, unknown> {
  return {
    name,
    description,
    personality,
    scenario,
    first_message: firstMessage,
    example_dialogue: exampleDialogue,
    system_prompt: systemPrompt,
    tags,
    ...DROPPED_ALIASES,
  };
}
