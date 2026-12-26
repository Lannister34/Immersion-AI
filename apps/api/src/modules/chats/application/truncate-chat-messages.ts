import type { ChatSessionDto } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import { touchTranscript } from '../domain/transcript-header-edits.js';
import { truncateMessagesFrom } from '../domain/transcript-message-edits.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface TruncateChatMessagesCommand {
  chatId: string;
  fromIndex: number;
}

export interface TruncateChatMessagesDependencies {
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

export async function truncateChatMessages(
  { chatId, fromIndex }: TruncateChatMessagesCommand,
  { clock, profile, transcripts }: TruncateChatMessagesDependencies,
): Promise<ChatSessionDto> {
  const updatedAt = clock.now().toISOString();
  const session = await transcripts.mutate(chatId, (transcript) =>
    touchTranscript(truncateMessagesFrom(transcript, fromIndex), updatedAt),
  );

  return toChatSessionResponse(session, profile);
}
