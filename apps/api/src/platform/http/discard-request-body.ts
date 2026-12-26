import { finished, type Readable } from 'node:stream';

export interface DiscardRequestBodyOptions {
  readonly signal: AbortSignal;
  readonly silenceTimeoutMs: number;
}

export function discardRequestBody(
  body: Readable,
  { signal, silenceTimeoutMs }: DiscardRequestBodyOptions,
): Promise<void> {
  return new Promise((resolve) => {
    const silence = new AbortController();
    const silenceTimer = setTimeout(() => silence.abort(), silenceTimeoutMs);
    const restartSilenceTimer = () => {
      silenceTimer.refresh();
    };

    body.on('data', restartSilenceTimer);
    finished(body, { signal: AbortSignal.any([signal, silence.signal]), writable: false }, () => {
      clearTimeout(silenceTimer);
      body.off('data', restartSilenceTimer);
      resolve();
    });
    body.resume();
  });
}
