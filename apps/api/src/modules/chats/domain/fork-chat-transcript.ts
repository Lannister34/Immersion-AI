import { blankTranscriptHeader } from './blank-transcript-header.js';
import { ChatMessageNotFoundError } from './chat-errors.js';
import type { ChatTranscript } from './chat-transcript.js';
import { reconcileWorldNotesWithTranscript } from './world-notes-rollback.js';

export interface ChatForkPlan {
  readonly createdAt: string;
  readonly newChatId: string;
  readonly throughIndex: number;
  readonly title: string;
}

export function forkChatTranscript(
  source: ChatTranscript,
  { createdAt, newChatId, throughIndex, title }: ChatForkPlan,
): ChatTranscript {
  if (throughIndex < 1 || throughIndex > source.messages.length) {
    throw new ChatMessageNotFoundError(source.chatId, throughIndex);
  }

  const { characterId, characterName, generationSettings, lorebookIds, scenarioId, scenarioName, userName } =
    source.header;
  const messages = source.messages.slice(0, throughIndex);

  return {
    chatId: newChatId,
    header: {
      ...blankTranscriptHeader(),
      characterId,
      characterName,
      createdAt,
      generationSettings,
      lorebookIds,
      scenarioId,
      scenarioName,
      title: title.trim(),
      updatedAt: createdAt,
      userName,
      worldNotes: reconcileWorldNotesWithTranscript(source.header.worldNotes, messages),
    },
    messages,
  };
}
