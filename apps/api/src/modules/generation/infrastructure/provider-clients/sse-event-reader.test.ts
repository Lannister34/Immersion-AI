import { describe, expect, it } from 'vitest';

import { chunkedByteStream } from '../../../../test-support/chunked-byte-stream.js';
import { readSseEvents } from './sse-event-reader.js';

interface ReadEvent {
  readonly event: string | null;
  readonly data: string;
  readonly fields: Record<string, string>;
}

async function readAll(body: ReadableStream<Uint8Array>): Promise<ReadEvent[]> {
  const events: ReadEvent[] = [];

  for await (const { data, event, fields } of readSseEvents(body)) {
    events.push({ data, event, fields: Object.fromEntries(fields) });
  }

  return events;
}

function splitIntoSingleBytes(text: string): Uint8Array[] {
  return Array.from(new TextEncoder().encode(text), (byte) => Uint8Array.of(byte));
}

function dataEvent(data: string, event: string | null = null): ReadEvent {
  return { data, event, fields: {} };
}

describe('readSseEvents', () => {
  it('dispatches one event per blank line', async () => {
    expect(await readAll(chunkedByteStream(['data: один\n\ndata: два\n\n']))).toEqual([
      dataEvent('один'),
      dataEvent('два'),
    ]);
  });

  it('joins multi-line data fields', async () => {
    expect(await readAll(chunkedByteStream(['data: первая\ndata:\ndata: третья\n\n']))).toEqual([
      dataEvent('первая\n\nтретья'),
    ]);
  });

  it('ends lines at CRLF, LF and CR alike', async () => {
    expect(await readAll(chunkedByteStream(['data: a\r\n\r\ndata: b\n\ndata: c\r\rdata: d\r\n\n']))).toEqual([
      dataEvent('a'),
      dataEvent('b'),
      dataEvent('c'),
      dataEvent('d'),
    ]);
  });

  it('reads a CR that ends one chunk and an LF that starts the next as a single line end', async () => {
    expect(await readAll(chunkedByteStream(['data: a\r', '\ndata: b\r', '\n\r', '\n']))).toEqual([dataEvent('a\nb')]);
  });

  it('reassembles events split at every byte, Cyrillic and emoji included', async () => {
    const stream = 'event: message\r\ndata: Привет, мир 🌍\r\ndata: ещё строка\r\n\r\ndata: 終わり\n\n';

    expect(await readAll(chunkedByteStream(splitIntoSingleBytes(stream)))).toEqual([
      dataEvent('Привет, мир 🌍\nещё строка', 'message'),
      dataEvent('終わり'),
    ]);
  });

  it('skips comment lines, which servers send as keep-alive pings', async () => {
    expect(await readAll(chunkedByteStream([': ping\n\n:\ndata: ответ\n: ещё пинг\n\n']))).toEqual([
      dataEvent('ответ'),
    ]);
  });

  it('strips exactly one leading space from a value', async () => {
    expect(await readAll(chunkedByteStream(['data:без пробела\n\ndata:   три пробела\n\n']))).toEqual([
      dataEvent('без пробела'),
      dataEvent('  три пробела'),
    ]);
  });

  it('reads a line without a colon as a field with an empty value', async () => {
    expect(await readAll(chunkedByteStream(['data\ndata\n\n']))).toEqual([dataEvent('\n')]);
  });

  it('names the event type and leaves the id and retry fields out', async () => {
    expect(
      await readAll(chunkedByteStream(['id: 7\nretry: 1000\nevent: message_stop\ndata: {"type":"message_stop"}\n\n'])),
    ).toEqual([dataEvent('{"type":"message_stop"}', 'message_stop')]);
  });

  it('keeps the llama-server error field, even on an event without data', async () => {
    expect(await readAll(chunkedByteStream(['error: {"code":500,"message":"нет памяти"}\n\n']))).toEqual([
      { data: '', event: null, fields: { error: '{"code":500,"message":"нет памяти"}' } },
    ]);
  });

  it('dispatches no empty events for runs of blank lines', async () => {
    expect(await readAll(chunkedByteStream(['\n\n\r\n', 'data: один\n\n\n\n']))).toEqual([dataEvent('один')]);
  });

  it('drops a leading byte order mark', async () => {
    expect(await readAll(chunkedByteStream(['\uFEFFdata: один\n\n']))).toEqual([dataEvent('один')]);
  });

  it('dispatches a final event without a trailing blank line', async () => {
    expect(await readAll(chunkedByteStream(['data: один\n\ndata: [DONE]']))).toEqual([
      dataEvent('один'),
      dataEvent('[DONE]'),
    ]);
  });

  it('dispatches the pending event when the body ends inside a frame', async () => {
    expect(await readAll(chunkedByteStream(['data: {"choices":[{"delta":']))).toEqual([
      dataEvent('{"choices":[{"delta":'),
    ]);
  });

  it('fails with the error of a body that breaks mid-stream', async () => {
    const failure = new TypeError('terminated');

    await expect(readAll(chunkedByteStream(['data: один\n\n'], { ending: { error: failure } }))).rejects.toBe(failure);
  });

  it('cancels the body when the consumer stops early', async () => {
    let cancelled = false;
    const body = chunkedByteStream(['data: один\n\n'], {
      ending: 'hold',
      onCancel: () => {
        cancelled = true;
      },
    });

    for await (const event of readSseEvents(body)) {
      expect(event.data).toBe('один');
      break;
    }

    expect(cancelled).toBe(true);
    expect(body.locked).toBe(false);
  });

  it('leaves a body read to its end uncancelled', async () => {
    let cancelled = false;
    const body = chunkedByteStream(['data: один\n\n'], {
      onCancel: () => {
        cancelled = true;
      },
    });

    await readAll(body);

    expect(cancelled).toBe(false);
  });

  it("a failing cancel on an errored body does not replace the consumer's error", async () => {
    const consumerError = new Error('Модель прислала повреждённый фрагмент ответа.');
    const body = chunkedByteStream(['data: {oops\n\n'], {
      ending: 'hold',
      onCancel: () => {
        throw new Error('cancel failed');
      },
    });

    const consume = async () => {
      for await (const _event of readSseEvents(body)) {
        throw consumerError;
      }
    };

    await expect(consume()).rejects.toBe(consumerError);
  });
});
