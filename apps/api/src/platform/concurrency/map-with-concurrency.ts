export interface MapWithConcurrencyOptions {
  readonly signal?: AbortSignal | undefined;
}

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  map: (item: T) => Promise<R>,
  { signal }: MapWithConcurrencyOptions = {},
): Promise<R[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`The concurrency limit must be a positive integer, got ${limit}`);
  }

  const results = new Array<R>(items.length);
  const remaining = items.entries();
  let failed = false;

  async function mapRemaining(): Promise<void> {
    for (const [index, item] of remaining) {
      if (failed) {
        return;
      }

      try {
        signal?.throwIfAborted();
        results[index] = await map(item);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => mapRemaining()));

  return results;
}
