import type { GetChatSessionResponse } from '@immersion/contracts/chats';

import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface GetChatSessionDependencies {
  readonly profile: ProfileUserNameSource;
  readonly transcripts: Pick<ChatTranscriptStore, 'read'>;
}

export async function getChatSession(
  { chatId }: { chatId: string },
  { profile, transcripts }: GetChatSessionDependencies,
): Promise<GetChatSessionResponse | null> {
  const session = await transcripts.read(chatId);
  if (!session) {
    return null;
  }

  return toChatSessionResponse(session, profile);
}
