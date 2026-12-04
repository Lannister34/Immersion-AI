import type { WorldNotesUpdateStatusResponse } from '@immersion/contracts/generation';
import { type DataTag, queryOptions, type UnusedSkipTokenOptions } from '@tanstack/react-query';

import { pollingInterval } from '../../../shared/api/poll-backoff';
import { getWorldNotesUpdateStatus } from '../api/get-world-notes-update-status';

const pollWhileUpdating = pollingInterval(1_000);

export interface WorldNotesTranscriptMark {
  behindTranscript: boolean;
  lastMessageLength: number;
  messageCount: number;
}

type WorldNotesUpdateStatusQueryKey = readonly ['generation', 'world-notes-update', string, number, number, boolean];

type WorldNotesUpdateStatusQueryOptions = UnusedSkipTokenOptions<
  WorldNotesUpdateStatusResponse,
  Error,
  WorldNotesUpdateStatusResponse,
  WorldNotesUpdateStatusQueryKey
> & { queryKey: DataTag<WorldNotesUpdateStatusQueryKey, WorldNotesUpdateStatusResponse, Error> };

export function worldNotesUpdateStatusQueryBaseKey(
  chatId: string,
): readonly ['generation', 'world-notes-update', string] {
  return ['generation', 'world-notes-update', chatId];
}

export function worldNotesUpdateStatusQueryOptions(
  chatId: string,
  { behindTranscript, lastMessageLength, messageCount }: WorldNotesTranscriptMark,
): WorldNotesUpdateStatusQueryOptions {
  return queryOptions({
    queryKey: [
      ...worldNotesUpdateStatusQueryBaseKey(chatId),
      messageCount,
      lastMessageLength,
      behindTranscript,
    ] as const,
    queryFn: ({ signal }) => getWorldNotesUpdateStatus(chatId, { signal }),
    refetchInterval: (query) => {
      const state = query.state.data?.status.state;
      return state === 'queued' || state === 'running' ? pollWhileUpdating(query) : false;
    },
  });
}
