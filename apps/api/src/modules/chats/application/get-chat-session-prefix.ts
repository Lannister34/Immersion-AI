import type { ChatSessionDto } from '@immersion/contracts/chats';
import { assertTranscriptUnchanged } from '../domain/assert-transcript-unchanged.js';
import { ChatNotFoundError } from '../domain/chat-errors.js';
import type { TranscriptPrecondition } from '../domain/transcript-precondition.js';
import { chatSessionPrefixOf } from './chat-session-prefix.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface ChatSessionPrefixQuery {
  readonly expected: TranscriptPrecondition;
  readonly keptMessageCount: number;
}

export interface GetChatSessionPrefixCommand extends ChatSessionPrefixQuery {
  readonly chatId: string;
}

export interface GetChatSessionPrefixDependencies {
  readonly profile: ProfileUserNameSource;
  readonly transcripts: Pick<ChatTranscriptStore, 'read'>;
}

export async function getChatSessionPrefix(
  { chatId, expected, keptMessageCount }: GetChatSessionPrefixCommand,
  { profile, transcripts }: GetChatSessionPrefixDependencies,
): Promise<ChatSessionDto> {
  const session = await transcripts.read(chatId);

  if (!session) {
    throw new ChatNotFoundError(chatId);
  }

  assertTranscriptUnchanged(chatId, session.messages, expected);

  return toChatSessionResponse(chatSessionPrefixOf(session, keptMessageCount), profile);
}
