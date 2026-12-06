import type { ChatWorldNotesDto } from '@immersion/contracts/chats';

export const DISABLED_WORLD_NOTES: ChatWorldNotesDto = {
  behindTranscript: false,
  chronicle: { from: 0, to: 0 },
  coveredMessageCount: null,
  enabled: false,
  pinned: '',
  revision: 0,
  text: '',
  updatedAt: null,
  updatedBy: null,
};
