import { useSyncExternalStore } from 'react';

import { type StreamedReply, streamedReplyOf } from '../view-models/streamed-reply';
import type { StreamedReplySource } from './streamed-reply-store';

export function useStreamedReply(source: StreamedReplySource, jobId: string | undefined): StreamedReply {
  return streamedReplyOf(useSyncExternalStore(source.subscribe, source.read), jobId);
}
