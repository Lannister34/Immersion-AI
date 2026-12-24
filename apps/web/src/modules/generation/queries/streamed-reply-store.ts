import {
  EMPTY_STREAMED_REPLY_BUFFER,
  reduceStreamedReply,
  type StreamedReplyBuffer,
  type StreamedReplyEvent,
} from '../view-models/streamed-reply';

export interface StreamedReplyStore {
  dispatch: (event: StreamedReplyEvent) => void;
  read: () => StreamedReplyBuffer;
  subscribe: (listener: () => void) => () => void;
}

export function createStreamedReplyStore(): StreamedReplyStore {
  let buffer = EMPTY_STREAMED_REPLY_BUFFER;
  const listeners = new Set<() => void>();

  return {
    dispatch: (event) => {
      const next = reduceStreamedReply(buffer, event);
      if (next === buffer) {
        return;
      }
      buffer = next;
      for (const listener of listeners) {
        listener();
      }
    },
    read: () => buffer,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
