import type { StoredDocument } from '../../../platform/storage/json-file-collection.js';
import { nonBlankText } from '../../../platform/storage/non-blank-text.js';
import { storedDocumentName } from '../../../platform/storage/stored-document-name.js';
import { trimmedTexts } from '../../../platform/storage/trimmed-texts.js';
import type { ScenarioFields, ScenarioRecord } from '../application/scenario-store.js';
import type { StoredScenario } from './stored-scenario-schema.js';

export function toScenarioFields(id: string, stored: StoredScenario): ScenarioFields {
  return {
    concept: nonBlankText(stored.concept) ?? '',
    content: nonBlankText(stored.content) ?? '',
    firstMessage: nonBlankText(stored.firstMessage) ?? '',
    name: storedDocumentName(id, stored.name),
    tags: trimmedTexts(stored.tags ?? []),
  };
}

export function toScenarioRecord({ createdAt, id, stored, updatedAt }: StoredDocument<StoredScenario>): ScenarioRecord {
  return { ...toScenarioFields(id, stored), createdAt, id, updatedAt };
}

export function toStoredScenario({
  concept,
  content,
  firstMessage,
  name,
  tags,
}: ScenarioFields): Record<string, unknown> {
  return { name, content, concept, firstMessage, tags };
}
