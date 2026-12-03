import { WORLD_NOTES_TEXT_MAX_LENGTH } from '@immersion/contracts/chats';

import { ProviderGenerationError } from './generation-errors.js';

export const WORLD_NOTES_NO_CHANGES = 'NO_CHANGES';

export type WorldNotesModelOutput = { readonly kind: 'notes'; readonly text: string } | { readonly kind: 'unchanged' };

const FENCED_OUTPUT = /^```[^\n]*\n([\s\S]*?)\n?```$/u;
const NO_CHANGES_OUTPUT = /^[\s"'`*[(]*NO[_ ]CHANGES[\s"'`*.!\])]*$/iu;

export function buildWorldNotesInstruction(): string {
  return [
    '[OOC: Pause the story. You are the note keeper of this roleplay now, not the narrator.',
    'Update the world notes from the whole conversation above and the world notes in the system message.',
    'Cover the setting and its rules; every named character with appearance, personality, motives,',
    'relationships and secrets; places; items that matter; open plot threads.',
    'Keep every fact that still holds, add what the story has established since, and drop only what',
    'the story has ruled out. Never repeat the facts pinned by the user.',
    'Write short factual lines under short headings, no narration, in the language of the story.',
    `Stay under ${WORLD_NOTES_TEXT_MAX_LENGTH} characters.`,
    `If the story has established nothing new, answer exactly ${WORLD_NOTES_NO_CHANGES}.`,
    'Otherwise answer with the complete updated notes and nothing else.]',
  ].join(' ');
}

export function parseWorldNotesModelOutput(content: string): WorldNotesModelOutput {
  const trimmed = content.trim();
  const text = (FENCED_OUTPUT.exec(trimmed)?.[1] ?? trimmed).trim();

  if (NO_CHANGES_OUTPUT.test(text)) {
    return { kind: 'unchanged' };
  }

  if (text.length === 0) {
    throw new ProviderGenerationError('Модель вернула пустые заметки.');
  }

  if (text.length > WORLD_NOTES_TEXT_MAX_LENGTH) {
    throw new ProviderGenerationError(
      `Заметки получились длиннее ${WORLD_NOTES_TEXT_MAX_LENGTH} символов — старые оставлены без изменений.`,
    );
  }

  return { kind: 'notes', text };
}
