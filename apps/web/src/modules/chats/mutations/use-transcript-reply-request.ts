import { useCallback } from 'react';

import type { ChatReplyGeneration, TranscriptReplyRequest } from '../../generation';
import { dismissChatDraftSendError } from '../drafts/chat-draft';
import { useChatDraftStore } from '../drafts/use-chat-draft-store';

export type RequestTranscriptReply = (kind: TranscriptReplyRequest['kind']) => Promise<void>;

const ignoreErrorShownByGenerationState = (): void => undefined;

export function useTranscriptReplyRequest(
  chatId: string,
  request: ChatReplyGeneration['request'],
): RequestTranscriptReply {
  const draftStore = useChatDraftStore();

  return useCallback(
    async (kind) => {
      draftStore.update(chatId, dismissChatDraftSendError);
      await request({ kind }).catch(ignoreErrorShownByGenerationState);
    },
    [chatId, draftStore, request],
  );
}
