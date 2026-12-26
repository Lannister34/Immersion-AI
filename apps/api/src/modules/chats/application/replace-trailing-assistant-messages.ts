import type { ChatSessionDto } from '@immersion/contracts/chats';

import { touchTranscript } from '../domain/transcript-header-edits.js';
import { replaceTrailingMessages } from '../domain/transcript-message-edits.js';
import type { TranscriptPrecondition } from '../domain/transcript-precondition.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface AssistantReplyInput {
  readonly content: string;
  readonly createdAt: string;
  readonly reasoning: string | null;
  readonly stoppedAtTokenLimit: boolean;
}

export interface TrailingAssistantMessagesReplacement {
  readonly answeredContent: string;
  readonly expected: TranscriptPrecondition;
  readonly replacedContents: readonly string[];
  readonly reply: AssistantReplyInput;
}

export interface ReplaceTrailingAssistantMessagesCommand extends TrailingAssistantMessagesReplacement {
  readonly chatId: string;
}

export interface ReplaceTrailingAssistantMessagesDependencies {
  readonly profile: ProfileUserNameSource;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

export async function replaceTrailingAssistantMessages(
  { answeredContent, chatId, expected, replacedContents, reply }: ReplaceTrailingAssistantMessagesCommand,
  { profile, transcripts }: ReplaceTrailingAssistantMessagesDependencies,
): Promise<ChatSessionDto> {
  const session = await transcripts.mutate(chatId, (transcript) =>
    touchTranscript(
      replaceTrailingMessages(transcript, {
        answered: { content: answeredContent, role: 'user' },
        expected,
        replaced: replacedContents.map((content) => ({ content, role: 'assistant' })),
        replacement: { ...reply, role: 'assistant' },
      }),
      reply.createdAt,
    ),
  );

  return toChatSessionResponse(session, profile);
}
