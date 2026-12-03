import type { ChatWorldNotesDto } from '@immersion/contracts/chats';

export function disabledWorldNotes(): ChatWorldNotesDto {
  return {
    coveredMessageCount: null,
    enabled: false,
    pinned: '',
    revision: 0,
    text: '',
    updatedAt: null,
    updatedBy: null,
  };
}
