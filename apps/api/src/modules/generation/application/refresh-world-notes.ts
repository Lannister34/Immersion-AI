import type { WorldNotesUpdateStatusResponse } from '@immersion/contracts/generation';

import { ChatNotFoundError } from '../../chats/index.js';
import type { ChatSessionPort } from './generation-ports.js';
import type { WorldNotesUpdater } from './world-notes-updater.js';

export interface RefreshWorldNotesDependencies {
  readonly chats: Pick<ChatSessionPort, 'getChatSession'>;
  readonly worldNotes: WorldNotesUpdater;
}

export async function refreshWorldNotes(
  chatId: string,
  dependencies: RefreshWorldNotesDependencies,
): Promise<WorldNotesUpdateStatusResponse> {
  const session = await dependencies.chats.getChatSession(chatId);

  if (!session) {
    throw new ChatNotFoundError(chatId);
  }

  if (session.worldNotes.enabled) {
    dependencies.worldNotes.scheduleUpdate(chatId, { force: true });
  }

  return { status: dependencies.worldNotes.getStatus(chatId) };
}
