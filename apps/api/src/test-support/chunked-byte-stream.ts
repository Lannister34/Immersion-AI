export type ChunkedByteStreamEnding = 'close' | 'hold' | { readonly error: unknown };

export interface ChunkedByteStreamOptions {
  readonly ending?: ChunkedByteStreamEnding;
  readonly onCancel?: (reason: unknown) => void;
}

export function chunkedByteStream(
  chunks: readonly (string | Uint8Array)[],
  options: ChunkedByteStreamOptions = {},
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const ending = options.ending ?? 'close';
  let next = 0;

  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = chunks[next];

        if (chunk !== undefined) {
          next += 1;
          controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
          return;
        }

        if (ending === 'close') {
          controller.close();
        } else if (ending !== 'hold') {
          controller.error(ending.error);
        }
      },
      cancel(reason) {
        options.onCancel?.(reason);
      },
    },
    { highWaterMark: 0 },
  );
}
