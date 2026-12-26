import type { ChatSessionDto } from '@immersion/contracts/chats';

import { assertTranscriptUnchanged } from '../domain/assert-transcript-unchanged.js';
import type { AppendChatMessageInput } from '../domain/chat-records.js';
import { touchTranscript } from '../domain/transcript-header-edits.js';
import { appendMessages } from '../domain/transcript-message-edits.js';
import type { TranscriptPrecondition } from '../domain/transcript-precondition.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface AppendChatMessagesOptions {
  expected?: TranscriptPrecondition;
}

export interface AppendChatMessagesCommand extends AppendChatMessagesOptions {
  chatId: string;
  messages: AppendChatMessageInput[];
}

export interface AppendChatMessagesDependencies {
  readonly profile: ProfileUserNameSource;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

export async function appendChatMessages(
  { chatId, expected, messages }: AppendChatMessagesCommand,
  { profile, transcripts }: AppendChatMessagesDependencies,
): Promise<ChatSessionDto> {
  const lastAppended = messages.at(-1);
  const session = await transcripts.mutate(
    chatId,
    (transcript) => {
      if (expected) {
        assertTranscriptUnchanged(chatId, transcript.messages, expected);
      }

      return lastAppended === undefined
        ? transcript
        : touchTranscript(appendMessages(transcript, messages), lastAppended.createdAt);
    },
    { newAttachmentIds: messages.flatMap(({ attachments = [] }) => attachments.map(({ id }) => id)) },
  );

  return toChatSessionResponse(session, profile);
}
