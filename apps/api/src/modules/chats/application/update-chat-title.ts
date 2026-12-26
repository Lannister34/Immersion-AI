import type { ChatSummaryDto } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import { type ChatTitleChange, renameTranscript, touchTranscript } from '../domain/transcript-header-edits.js';
import { toChatSummaryDto } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';

export interface UpdateChatTitleInput extends ChatTitleChange {
  chatId: string;
}

export interface UpdateChatTitleDependencies {
  readonly clock: Clock;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

export async function updateChatTitle(
  { chatId, ...change }: UpdateChatTitleInput,
  { clock, transcripts }: UpdateChatTitleDependencies,
): Promise<ChatSummaryDto> {
  const updatedAt = clock.now().toISOString();
  const session = await transcripts.mutate(chatId, (transcript) =>
    touchTranscript(renameTranscript(transcript, change), updatedAt),
  );

  return toChatSummaryDto(session.chat);
}
