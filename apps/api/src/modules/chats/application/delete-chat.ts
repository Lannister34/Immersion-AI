import { ChatNotFoundError } from '../domain/chat-errors.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';

export interface DeleteChatDependencies {
  readonly transcripts: Pick<ChatTranscriptStore, 'delete'>;
}

export async function deleteChat(
  { chatId }: { chatId: string },
  { transcripts }: DeleteChatDependencies,
): Promise<void> {
  const deleted = await transcripts.delete(chatId);

  if (!deleted) {
    throw new ChatNotFoundError(chatId);
  }
}
