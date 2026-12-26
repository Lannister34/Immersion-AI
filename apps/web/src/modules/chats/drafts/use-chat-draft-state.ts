import type { ChatDraftState } from './chat-draft';
import { useChatDraftSelection } from './use-chat-draft-selection';

const wholeDraft = (draft: ChatDraftState): ChatDraftState => draft;

export function useChatDraftState(chatId: string): ChatDraftState {
  return useChatDraftSelection(chatId, wholeDraft);
}
