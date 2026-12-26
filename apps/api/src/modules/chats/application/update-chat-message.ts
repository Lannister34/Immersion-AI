import type { ChatSessionDto } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import { touchTranscript } from '../domain/transcript-header-edits.js';
import { replaceMessageContent } from '../domain/transcript-message-edits.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface UpdateChatMessageCommand {
  chatId: string;
  content: string;
  messageIndex: number;
}

export interface UpdateChatMessageDependencies {
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

export async function updateChatMessage(
  { chatId, content, messageIndex }: UpdateChatMessageCommand,
  { clock, profile, transcripts }: UpdateChatMessageDependencies,
): Promise<ChatSessionDto> {
  const updatedAt = clock.now().toISOString();
  const session = await transcripts.mutate(chatId, (transcript) =>
    touchTranscript(replaceMessageContent(transcript, messageIndex, content), updatedAt),
  );

  return toChatSessionResponse(session, profile);
}
