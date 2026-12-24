import type { ServerResponse } from 'node:http';

import { encodeSseMessage, type SseMessage } from './encode-sse-message.js';

export interface SseReply {
  readonly raw: ServerResponse;
  hijack(): unknown;
}

export interface SseStreamOptions {
  readonly heartbeatMs: number | null;
}

export interface SseStream {
  readonly closed: boolean;
  send(message: SseMessage): void;
  close(): void;
  onClose(listener: () => void): void;
}

const SSE_HEADERS = {
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  'Content-Type': 'text/event-stream; charset=utf-8',
  'X-Accel-Buffering': 'no',
};
const HEARTBEAT_FRAME = ': keepalive\n\n';

export function openSseStream(reply: SseReply, { heartbeatMs }: SseStreamOptions): SseStream {
  const response = reply.raw;
  const closeListeners: (() => void)[] = [];
  let closed = response.destroyed;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const settleClosed = () => {
    if (closed) {
      return;
    }

    closed = true;

    if (heartbeat !== null) {
      clearInterval(heartbeat);
    }

    for (const listener of closeListeners.splice(0)) {
      listener();
    }
  };

  response.once('close', settleClosed);
  reply.hijack();

  if (!closed) {
    response.writeHead(200, SSE_HEADERS);

    if (heartbeatMs !== null) {
      heartbeat = setInterval(() => response.write(HEARTBEAT_FRAME), heartbeatMs);
      heartbeat.unref();
    }
  }

  return {
    get closed() {
      return closed;
    },
    send(message) {
      if (!closed) {
        response.write(encodeSseMessage(message));
      }
    },
    close() {
      if (!closed) {
        response.end();
        settleClosed();
      }
    },
    onClose(listener) {
      if (closed) {
        listener();
      } else {
        closeListeners.push(listener);
      }
    },
  };
}
