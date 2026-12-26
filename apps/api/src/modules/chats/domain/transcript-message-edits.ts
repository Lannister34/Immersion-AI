import { assertTrailingMessages } from './assert-trailing-messages.js';
import { assertTranscriptUnchanged } from './assert-transcript-unchanged.js';
import { ChatMessageNotFoundError, ChatTranscriptChangedError } from './chat-errors.js';
import type { AppendChatMessageInput } from './chat-records.js';
import type { ChatTranscript, ChatTranscriptMessage } from './chat-transcript.js';
import { joinContinuationContent } from './continuation-content.js';
import { newTranscriptMessage } from './new-transcript-message.js';
import type { TranscriptMessageFingerprint, TranscriptPrecondition } from './transcript-precondition.js';
import { reconcileWorldNotesWithTranscript, type WorldNotesTranscriptChange } from './world-notes-rollback.js';

export interface LastAssistantMessageContinuation {
  continuation: string;
  expectedContentPrefix: string;
  expectedMessageIndex: number;
  stoppedAtTokenLimit: boolean;
}

export interface TrailingMessagesReplacement {
  readonly answered: TranscriptMessageFingerprint;
  readonly expected: TranscriptPrecondition;
  readonly replaced: readonly TranscriptMessageFingerprint[];
  readonly replacement: AppendChatMessageInput;
}

function withChangedMessages(
  transcript: ChatTranscript,
  messages: readonly ChatTranscriptMessage[],
  change: WorldNotesTranscriptChange | null = null,
): ChatTranscript {
  const { header } = transcript;
  const worldNotes = reconcileWorldNotesWithTranscript(header.worldNotes, messages, change);

  return { ...transcript, header: { ...header, worldNotes }, messages };
}

function requireMessage({ chatId, messages }: ChatTranscript, messageIndex: number): ChatTranscriptMessage {
  const message = messages[messageIndex - 1];

  if (message === undefined) {
    throw new ChatMessageNotFoundError(chatId, messageIndex);
  }

  return message;
}

export function appendMessages(
  transcript: ChatTranscript,
  messages: readonly AppendChatMessageInput[],
): ChatTranscript {
  return messages.length === 0
    ? transcript
    : { ...transcript, messages: [...transcript.messages, ...messages.map(newTranscriptMessage)] };
}

export function continueLastAssistantMessage(
  transcript: ChatTranscript,
  { continuation, expectedContentPrefix, expectedMessageIndex, stoppedAtTokenLimit }: LastAssistantMessageContinuation,
): ChatTranscript {
  const { chatId, messages } = transcript;
  const lastMessage = messages.at(-1);

  if (
    lastMessage?.role !== 'assistant' ||
    messages.length !== expectedMessageIndex ||
    !lastMessage.content.startsWith(expectedContentPrefix)
  ) {
    throw new ChatTranscriptChangedError(chatId);
  }

  const continued = {
    ...lastMessage,
    content: joinContinuationContent(lastMessage.content, continuation),
    stoppedAtTokenLimit: stoppedAtTokenLimit && lastMessage.storedExtraFields !== null,
  };

  return withChangedMessages(transcript, messages.with(expectedMessageIndex - 1, continued), {
    kind: 'extended',
    messageIndex: expectedMessageIndex,
    previous: lastMessage,
  });
}

export function replaceMessageContent(
  transcript: ChatTranscript,
  messageIndex: number,
  content: string,
): ChatTranscript {
  const edited = { ...requireMessage(transcript, messageIndex), content, stoppedAtTokenLimit: false };

  return withChangedMessages(transcript, transcript.messages.with(messageIndex - 1, edited));
}

export function removeMessage(transcript: ChatTranscript, messageIndex: number): ChatTranscript {
  const removed = requireMessage(transcript, messageIndex);
  const kept = transcript.messages.filter((message) => message !== removed);

  return withChangedMessages(transcript, kept, { kind: 'deleted', messageIndex });
}

export function truncateMessagesFrom(transcript: ChatTranscript, messageIndex: number): ChatTranscript {
  requireMessage(transcript, messageIndex);

  return withChangedMessages(transcript, transcript.messages.slice(0, messageIndex - 1));
}

export function replaceTrailingMessages(
  transcript: ChatTranscript,
  { answered, expected, replaced, replacement }: TrailingMessagesReplacement,
): ChatTranscript {
  const { chatId, messages } = transcript;
  assertTranscriptUnchanged(chatId, messages, expected);
  assertTrailingMessages(chatId, messages, [answered, ...replaced]);
  const kept = messages.slice(0, messages.length - replaced.length);

  return appendMessages(withChangedMessages(transcript, kept), [replacement]);
}
