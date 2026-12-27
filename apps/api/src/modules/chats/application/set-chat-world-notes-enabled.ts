import type { ChatSessionDto } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import { changeTranscriptWorldNotes, touchChangedTranscript } from '../domain/transcript-header-edits.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource } from './chats-ports.js';

export interface SetChatWorldNotesEnabledInput {
  chatId: string;
  enabled: boolean;
}

export interface SetChatWorldNotesEnabledDependencies {
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

export async function setChatWorldNotesEnabled(
  { chatId, enabled }: SetChatWorldNotesEnabledInput,
  { clock, profile, transcripts }: SetChatWorldNotesEnabledDependencies,
): Promise<ChatSessionDto> {
  const updatedAt = clock.now().toISOString();
  const session = await transcripts.mutate(chatId, (transcript) => {
    const switched = changeTranscriptWorldNotes(transcript, (current) =>
      current.enabled === enabled ? current : { ...current, enabled },
    );

    return touchChangedTranscript(transcript, switched, updatedAt);
  });

  return toChatSessionResponse(session, profile);
}
