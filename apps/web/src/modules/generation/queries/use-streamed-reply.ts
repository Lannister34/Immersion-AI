import { useSyncExternalStore } from 'react';

import { type StreamedReply, streamedReplyOf } from '../view-models/streamed-reply';
import type { StreamedReplyStore } from './streamed-reply-store';

export function useStreamedReply(store: StreamedReplyStore, jobId: string | undefined): StreamedReply {
  return streamedReplyOf(useSyncExternalStore(store.subscribe, store.read), jobId);
}
