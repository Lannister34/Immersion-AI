import { describe, expect, it } from 'vitest';

import { chunkedByteStream } from './chunked-byte-stream.js';

async function readChunks(reader: ReadableStreamDefaultReader<Uint8Array>, count: number): Promise<string[]> {
  const decoder = new TextDecoder();
  const chunks: string[] = [];

  for (let index = 0; index < count; index += 1) {
    const { value } = await reader.read();
    chunks.push(decoder.decode(value));
  }

  return chunks;
}

describe('chunkedByteStream', () => {
  it('hands out each chunk as its own read, then closes', async () => {
    const reader = chunkedByteStream(['один', Uint8Array.of(0x32)]).getReader();

    expect(await readChunks(reader, 2)).toEqual(['один', '2']);
    expect(await reader.read()).toEqual({ done: true, value: undefined });
  });

  it('errors only after every chunk was read, as a connection that breaks mid-stream does', async () => {
    const failure = new TypeError('terminated');
    const reader = chunkedByteStream(['один'], { ending: { error: failure } }).getReader();

    expect(await readChunks(reader, 1)).toEqual(['один']);
    await expect(reader.read()).rejects.toBe(failure);
  });

  it('holds the body open after its chunks and reports a cancel with its reason', async () => {
    const reasons: unknown[] = [];
    const reader = chunkedByteStream(['один'], {
      ending: 'hold',
      onCancel: (reason) => reasons.push(reason),
    }).getReader();

    expect(await readChunks(reader, 1)).toEqual(['один']);
    const pending = reader.read();
    await reader.cancel('хватит');

    expect(await pending).toEqual({ done: true, value: undefined });
    expect(reasons).toEqual(['хватит']);
  });
});
