export interface SettlesWithinOptions {
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
}

export function settlesWithin(
  promise: Promise<unknown>,
  { signal, timeoutMs }: SettlesWithinOptions,
): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }

    const finish = (settled: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', giveUp);
      resolve(settled);
    };
    const giveUp = () => finish(false);
    const timer = setTimeout(giveUp, timeoutMs);

    signal.addEventListener('abort', giveUp, { once: true });
    promise.then(
      () => finish(true),
      () => finish(true),
    );
  });
}
