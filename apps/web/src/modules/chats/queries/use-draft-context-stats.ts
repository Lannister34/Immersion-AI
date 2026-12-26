import { useQuery } from '@tanstack/react-query';

import { useDebouncedValue } from '../../../shared/hooks/use-debounced-value';
import { chatReplyPromptPreviewQueryOptions } from '../../generation';
import { useChatDraftSelection } from '../drafts/use-chat-draft-selection';
import { type ContextStats, toContextStats } from '../view-models/context-stats';

const DRAFT_ESTIMATE_DELAY_MS = 400;

export function useDraftContextStats(chatId: string): ContextStats | undefined {
  const text = useChatDraftSelection(chatId, (draft) => draft.text);
  const settledText = useDebouncedValue(text, DRAFT_ESTIMATE_DELAY_MS);
  const isSettledTextBlank = settledText.trim().length === 0;
  const { data } = useQuery({
    ...chatReplyPromptPreviewQueryOptions(chatId, settledText),
    enabled: !isSettledTextBlank,
  });

  return isSettledTextBlank || text.trim().length === 0 ? undefined : toContextStats(data);
}
