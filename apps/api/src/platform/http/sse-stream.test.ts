import { once } from 'node:events';
import http from 'node:http';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDeferred } from '../../test-support/deferred.js';
import { startLoopbackServer } from '../../test-support/loopback-server.js';
import { openSseStream, type SseStream, type SseStreamOptions } from './sse-stream.js';

const HEARTBEAT_MS = 15_000;

interface ServedStream {
  readonly stream: SseStream;
  readonly response: http.ServerResponse;
  readonly responseErrors: readonly unknown[];
  readonly responseClosed: Promise<void>;
}

interface StreamClient {
  readonly headers: http.IncomingHttpHeaders;
  readFrame(): Promise<string>;
  readToEnd(): Promise<string>;
  disconnect(): void;
}

interface ServedExchange {
  readonly client: StreamClient;
  readonly served: ServedStream;
}

async function connect(url: string): Promise<StreamClient> {
  const request = http.get(url, { agent: false });
  const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
    request.once('response', resolve);
    request.once('error', reject);
  });
  response.setEncoding('utf8');
  const chunks: AsyncIterator<string> = response[Symbol.asyncIterator]();
  let unread = '';

  return {
    headers: response.headers,
    async readFrame() {
      for (;;) {
        const end = unread.indexOf('\n\n');

        if (end !== -1) {
          const frame = unread.slice(0, end + 2);
          unread = unread.slice(end + 2);
          return frame;
        }

        const chunk = await chunks.next();

        if (chunk.done === true) {
          throw new Error('The stream ended inside a frame.');
        }

        unread += chunk.value;
      }
    },
    async readToEnd() {
      for (;;) {
        const chunk = await chunks.next();

        if (chunk.done === true) {
          return unread;
        }

        unread += chunk.value;
      }
    },
    disconnect() {
      request.destroy();
    },
  };
}

async function openExchange(
  options: SseStreamOptions,
  onOpen: (stream: SseStream) => void = (stream) => stream.send({ data: 'открыт' }),
): Promise<ServedExchange> {
  const opened = createDeferred<ServedStream>();
  const url = await startLoopbackServer((_request, response) => {
    const responseErrors: unknown[] = [];
    response.on('error', (error) => responseErrors.push(error));
    const responseClosed = new Promise<void>((resolve) => {
      response.once('close', () => resolve());
    });
    const stream = openSseStream({ hijack: () => undefined, raw: response }, options);
    onOpen(stream);
    opened.resolve({ response, responseClosed, responseErrors, stream });
  });
  const client = await connect(url);

  return { client, served: await opened.promise };
}

describe('openSseStream', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('hijacks the reply and answers with the event stream headers', async () => {
    const hijack = vi.fn();
    const url = await startLoopbackServer((_request, response) => {
      openSseStream({ hijack, raw: response }, { heartbeatMs: null }).close();
    });

    const client = await connect(url);

    expect(await client.readToEnd()).toBe('');
    expect(hijack).toHaveBeenCalledTimes(1);
    expect(client.headers).toMatchObject({
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'content-type': 'text/event-stream; charset=utf-8',
      'x-accel-buffering': 'no',
    });
  });

  it('sends each message as a frame in order and ends the response on close', async () => {
    const { client } = await openExchange({ heartbeatMs: null }, (stream) => {
      stream.send({ data: '{"текст":"Привет"}', event: 'chat.reply.delta' });
      stream.send({ data: '[DONE]' });
      stream.close();
    });

    expect(await client.readToEnd()).toBe('event: chat.reply.delta\ndata: {"текст":"Привет"}\n\ndata: [DONE]\n\n');
  });

  it('sends a heartbeat on the interval until the stream closes', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { client, served } = await openExchange({ heartbeatMs: HEARTBEAT_MS });
    expect(await client.readFrame()).toBe('data: открыт\n\n');

    vi.advanceTimersByTime(HEARTBEAT_MS - 1);
    served.stream.send({ data: 'до сигнала' });
    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(HEARTBEAT_MS);
    served.stream.close();
    vi.advanceTimersByTime(HEARTBEAT_MS);

    expect(await client.readToEnd()).toBe('data: до сигнала\n\n: keepalive\n\n: keepalive\n\n');
    expect(vi.getTimerCount()).toBe(0);
    expect(served.responseErrors).toEqual([]);
  });

  it('starts no heartbeat when none is asked for', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { served } = await openExchange({ heartbeatMs: null });

    expect(vi.getTimerCount()).toBe(0);
    served.stream.close();
  });

  it('writes nothing after close', async () => {
    const { client, served } = await openExchange({ heartbeatMs: null });

    served.stream.close();
    served.stream.send({ data: 'поздно' });
    served.stream.close();

    expect(served.stream.closed).toBe(true);
    expect(await client.readToEnd()).toBe('data: открыт\n\n');
    await served.responseClosed;
    expect(served.responseErrors).toEqual([]);
  });

  it('closes itself and stops its heartbeat when the client disconnects', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { client, served } = await openExchange({ heartbeatMs: HEARTBEAT_MS });
    const onClose = vi.fn();
    served.stream.onClose(onClose);
    await client.readFrame();
    expect(served.stream.closed).toBe(false);

    client.disconnect();
    await served.responseClosed;
    const write = vi.spyOn(served.response, 'write');
    served.stream.send({ data: 'никому' });
    served.stream.close();

    expect(served.stream.closed).toBe(true);
    expect(write).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls each close listener once, and at once when the stream is already closed', async () => {
    const { served } = await openExchange({ heartbeatMs: null });
    const early = vi.fn();
    const late = vi.fn();
    served.stream.onClose(early);

    served.stream.close();
    served.stream.onClose(late);
    await served.responseClosed;

    expect(early).toHaveBeenCalledTimes(1);
    expect(late).toHaveBeenCalledTimes(1);
  });

  it('opens closed and writes nothing when the client has already left', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const arrived = createDeferred<http.ServerResponse>();
    const url = await startLoopbackServer((_request, response) => arrived.resolve(response));
    const request = http.get(url, { agent: false });
    request.on('error', () => undefined);
    const response = await arrived.promise;
    const responseClosed = once(response, 'close');
    request.destroy();
    await responseClosed;
    const hijack = vi.fn();

    const stream = openSseStream({ hijack, raw: response }, { heartbeatMs: HEARTBEAT_MS });
    stream.send({ data: 'никому' });

    expect(hijack).toHaveBeenCalledTimes(1);
    expect(stream.closed).toBe(true);
    expect(response.headersSent).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
