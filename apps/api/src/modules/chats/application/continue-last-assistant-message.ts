import type { ChatSessionDto } from '@immersion/contracts/chats';

import { touchTranscript } from '../domain/transcript-header-edits.js';
import {
  continueLastAssistantMessage,
  type LastAssistantMessageContinuation,
} from '../domain/transcript-message-edits.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface AssistantMessageContinuationInput extends LastAssistantMessageContinuation {
  updatedAt: string;
}

export interface AppendAssistantMessageContinuationCommand extends AssistantMessageContinuationInput {
  chatId: string;
}

export interface AppendAssistantMessageContinuationDependencies {
  readonly profile: ProfileUserNameSource;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

export async function appendAssistantMessageContinuation(
  { chatId, updatedAt, ...continuation }: AppendAssistantMessageContinuationCommand,
  { profile, transcripts }: AppendAssistantMessageContinuationDependencies,
): Promise<ChatSessionDto> {
  const session = await transcripts.mutate(chatId, (transcript) =>
    touchTranscript(continueLastAssistantMessage(transcript, continuation), updatedAt),
  );

  return toChatSessionResponse(session, profile);
}
