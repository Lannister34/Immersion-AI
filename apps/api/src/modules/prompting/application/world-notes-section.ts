import type { ChatWorldNotesDto } from '@immersion/contracts/chats';

const WORLD_NOTES_SECTION_HEADING = 'World notes: established facts of this story. Stay consistent with them.';
const WORLD_NOTES_PINNED_HEADING = 'Pinned by the user:';
const WORLD_NOTES_TEXT_HEADING = 'Notes:';

export function buildWorldNotesSection(notes: Pick<ChatWorldNotesDto, 'enabled' | 'pinned' | 'text'>): string | null {
  if (!notes.enabled) {
    return null;
  }

  const pinned = notes.pinned.trim();
  const text = notes.text.trim();

  if (pinned.length === 0 && text.length === 0) {
    return null;
  }

  return [
    WORLD_NOTES_SECTION_HEADING,
    pinned.length > 0 ? `${WORLD_NOTES_PINNED_HEADING}\n${pinned}` : null,
    text.length > 0 ? `${WORLD_NOTES_TEXT_HEADING}\n${text}` : null,
  ]
    .filter((part): part is string => part !== null)
    .join('\n\n');
}
