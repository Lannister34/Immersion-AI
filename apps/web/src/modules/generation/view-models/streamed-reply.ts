import type { ReplyChannel } from '@immersion/contracts/generation';

export interface StreamedReply {
  reasoning: string;
  reply: string;
}

export interface StreamedReplyBuffer extends StreamedReply {
  jobId: string | null;
}

export interface StreamedReplyOpened {
  jobId: string;
  type: 'opened';
}

export interface StreamedReplyDelta {
  channel: ReplyChannel;
  delta: string;
  jobId: string;
  type: 'delta';
}

export interface StreamedReplyFinished {
  jobId: string;
  type: 'finished';
}

export type StreamedReplyEvent = StreamedReplyOpened | StreamedReplyDelta | StreamedReplyFinished;

const EMPTY_STREAMED_REPLY: StreamedReply = { reasoning: '', reply: '' };

export const EMPTY_STREAMED_REPLY_BUFFER: StreamedReplyBuffer = { ...EMPTY_STREAMED_REPLY, jobId: null };

export function reduceStreamedReply(buffer: StreamedReplyBuffer, event: StreamedReplyEvent): StreamedReplyBuffer {
  if (event.type === 'opened') {
    return event.jobId === buffer.jobId ? buffer : { ...EMPTY_STREAMED_REPLY, jobId: event.jobId };
  }
  if (event.jobId !== buffer.jobId) {
    return buffer;
  }
  if (event.type === 'finished') {
    return { ...EMPTY_STREAMED_REPLY, jobId: buffer.jobId };
  }

  return event.channel === 'reasoning'
    ? { ...buffer, reasoning: buffer.reasoning + event.delta }
    : { ...buffer, reply: buffer.reply + event.delta };
}

export function streamedReplyOf(buffer: StreamedReplyBuffer, jobId: string | undefined): StreamedReply {
  return buffer.jobId === jobId ? buffer : EMPTY_STREAMED_REPLY;
}
