import { WORLD_NOTES_NO_CHANGES } from './world-notes-edit-protocol.js';
import {
  WORLD_NOTES_LOOSE_TEXT_TITLE,
  WORLD_NOTES_SIZE_CAP,
  type WorldNotesSectionKey,
  worldNotesSectionSpec,
} from './world-notes-sections.js';

export interface WorldNotesUpdateInstructionInput {
  readonly droppedMessages: string | null;
  readonly notesLength: number;
  readonly protagonist: string;
}

function sentences(...parts: string[]): string {
  return parts.join(' ');
}

function heading(key: WorldNotesSectionKey): string {
  const spec = worldNotesSectionSpec(key);
  return `## ${spec.title} (up to ${spec.budget} characters)`;
}

function chronicleRule(droppedMessages: string | null): string {
  if (droppedMessages === null) {
    return sentences(
      `${heading('chronicle')}: the story the narrator can no longer see.`,
      'The narrator still sees every message, so leave this section alone.',
    );
  }

  return sentences(
    `${heading('chronicle')}: the story the narrator can no longer see.`,
    "The messages at the end of this request have just dropped out of the narrator's view.",
    'ADD to Хроника a few short lines that keep what still matters from them: events, decisions, places and',
    'details the story may come back to. You must add at least one line.',
  );
}

export function buildWorldNotesUpdateInstruction({
  droppedMessages,
  notesLength,
  protagonist,
}: WorldNotesUpdateInstructionInput): string {
  const rules = [
    '[OOC: Pause the story. You are the note keeper of this roleplay now, not the narrator.',
    sentences(
      'The narrator always sees the system message and the messages above, so the world notes must hold only what',
      'those do not say. Never copy, list or retell anything written there or in the facts pinned by the user: no',
      'descriptions of the scene, the room or the weather, no recap of what has just happened.',
    ),
    '',
    'The notes have four sections:',
    sentences(
      `${heading('characters')}: one "### <name>" subsection for every named character, ${protagonist} (the`,
      'protagonist) included: appearance, personality, manner of speech, a short backstory, the relation to',
      `${protagonist} and to the others. Where the story leaves these open, decide them once, consistent with the`,
      'text, and keep them afterwards; change them only when the story contradicts them.',
    ),
    `${heading('hidden')}: what the story has not shown openly: motives, secrets, plans, who knows what.`,
    `${heading('threads')}: open plot threads; remove a thread once the story resolves it.`,
    chronicleRule(droppedMessages),
    sentences(
      `Text under any other heading, or before the first heading (call it ${WORLD_NOTES_LOOSE_TEXT_TITLE}), is left`,
      'from an older layout: move what the messages above do not say into the four sections, then REMOVE it.',
    ),
    sentences(
      `The notes are now ${notesLength} of ${WORLD_NOTES_SIZE_CAP} characters.`,
      'Write in the language of the story, and keep the section names exactly as given.',
    ),
    '',
    'Answer only with edit commands. Each command is a line of its own, followed by its lines:',
    'ADD <section> / <name>: adds the lines below; a missing subsection is created.',
    'SET <section> / <name>: replaces all lines of that subsection with the lines below.',
    'REPLACE <section> / <name>: below it, the old line, then the new line starting with =>.',
    'REMOVE <section> / <name>: removes the lines below; with no lines below, the whole subsection.',
    'Leave out " / <name>" for a section without subsections. Example:',
    'SET Персонажи / <name>',
    '- <line>',
    '- <line>',
    'ADD Нити',
    '- <line>',
    'REPLACE Скрытое',
    '- <old line>',
    '=> - <new line>',
    `If nothing needs to change, answer exactly ${WORLD_NOTES_NO_CHANGES}.]`,
  ].join('\n');

  if (droppedMessages === null) {
    return rules;
  }

  return `${rules}\n\nMessages that have dropped out of the narrator's view, oldest first:\n${droppedMessages}`;
}
