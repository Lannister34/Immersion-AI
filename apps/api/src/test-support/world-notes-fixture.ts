import type { ChatWorldNotesDto } from '@immersion/contracts/chats';

export function disabledWorldNotes(): ChatWorldNotesDto {
  return {
    behindTranscript: false,
    coveredMessageCount: null,
    enabled: false,
    pinned: '',
    revision: 0,
    text: '',
    updatedAt: null,
    updatedBy: null,
  };
}

export function enabledWorldNotes(overrides: Partial<ChatWorldNotesDto> = {}): ChatWorldNotesDto {
  return { ...disabledWorldNotes(), enabled: true, ...overrides };
}
