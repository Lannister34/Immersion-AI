import type { ChatSessionDto } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import { setTranscriptLorebooks, touchTranscript } from '../domain/transcript-header-edits.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface UpdateChatLorebooksCommand {
  chatId: string;
  lorebookIds: string[];
}

export interface UpdateChatLorebooksDependencies {
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

export async function updateChatLorebooks(
  { chatId, lorebookIds }: UpdateChatLorebooksCommand,
  { clock, profile, transcripts }: UpdateChatLorebooksDependencies,
): Promise<ChatSessionDto> {
  const updatedAt = clock.now().toISOString();
  const session = await transcripts.mutate(chatId, (transcript) =>
    touchTranscript(setTranscriptLorebooks(transcript, lorebookIds), updatedAt),
  );

  return toChatSessionResponse(session, profile);
}
