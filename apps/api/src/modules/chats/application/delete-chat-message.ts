import type { ChatSessionDto } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import { touchTranscript } from '../domain/transcript-header-edits.js';
import { removeMessage } from '../domain/transcript-message-edits.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface DeleteChatMessageCommand {
  chatId: string;
  messageIndex: number;
}

export interface DeleteChatMessageDependencies {
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

export async function deleteChatMessage(
  { chatId, messageIndex }: DeleteChatMessageCommand,
  { clock, profile, transcripts }: DeleteChatMessageDependencies,
): Promise<ChatSessionDto> {
  const updatedAt = clock.now().toISOString();
  const session = await transcripts.mutate(chatId, (transcript) =>
    touchTranscript(removeMessage(transcript, messageIndex), updatedAt),
  );

  return toChatSessionResponse(session, profile);
}
