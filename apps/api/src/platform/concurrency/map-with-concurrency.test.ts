import { describe, expect, it, onTestFinished } from 'vitest';

import { createDeferred } from '../../test-support/deferred.js';
import { mapWithConcurrency } from './map-with-concurrency.js';

function createHeldMap(items: readonly string[]) {
  const held = new Map(items.map((item) => [item, createDeferred<() => string>()]));
  const allStarted = new Map(items.map((_, index) => [index + 1, createDeferred()]));
  const started: string[] = [];

  return {
    started,
    whenStarted: async (count: number): Promise<void> => allStarted.get(count)?.promise,
    settle: (item: string, outcome: () => string = () => item.toUpperCase()): void => held.get(item)?.resolve(outcome),
    map: async (item: string): Promise<string> => {
      started.push(item);
      allStarted.get(started.length)?.resolve();
      const outcome = await held.get(item)?.promise;

      return outcome ? outcome() : 'never held';
    },
  };
}

function failWith(failure: Error): () => string {
  return () => {
    throw failure;
  };
}

describe('mapWithConcurrency', () => {
  it('keeps input order when later items finish first', async () => {
    const items = ['a', 'b', 'c'];
    const held = createHeldMap(items);

    const mapped = mapWithConcurrency(items, 3, held.map);
    for (const item of ['c', 'b', 'a']) {
      held.settle(item);
    }

    await expect(mapped).resolves.toEqual(['A', 'B', 'C']);
  });

  it('runs exactly the limit at once and starts the next item only when one finishes', async () => {
    const items = ['a', 'b', 'c', 'd'];
    const held = createHeldMap(items);

    const mapped = mapWithConcurrency(items, 2, held.map);
    await held.whenStarted(2);
    expect(held.started).toEqual(['a', 'b']);

    held.settle('b');
    await held.whenStarted(3);
    expect(held.started).toEqual(['a', 'b', 'c']);

    for (const item of ['a', 'c', 'd']) {
      held.settle(item);
    }
    await expect(mapped).resolves.toEqual(['A', 'B', 'C', 'D']);
  });

  it('rejects with the first failure and starts nothing more when a call still in flight succeeds', async () => {
    const items = ['a', 'b', 'c'];
    const held = createHeldMap(items);
    const failure = new Error('b failed');

    const mapped = mapWithConcurrency(items, 2, held.map);
    held.settle('b', failWith(failure));
    await expect(mapped).rejects.toBe(failure);

    held.settle('a');
    await new Promise((resolve) => setImmediate(resolve));
    expect(held.started).toEqual(['a', 'b']);
  });

  it('keeps the first failure when a call still in flight fails later, leaving no unhandled rejection', async () => {
    const items = ['a', 'b'];
    const held = createHeldMap(items);
    const firstFailure = new Error('b failed first');

    const mapped = mapWithConcurrency(items, 2, held.map);
    held.settle('b', failWith(firstFailure));
    await expect(mapped).rejects.toBe(firstFailure);

    const unhandled: unknown[] = [];
    const recordUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', recordUnhandled);
    onTestFinished(() => {
      process.off('unhandledRejection', recordUnhandled);
    });
    held.settle('a', failWith(new Error('a failed later')));
    await new Promise((resolve) => setImmediate(resolve));
    expect(unhandled).toEqual([]);
  });

  it('rejects when the mapper throws before returning a promise', async () => {
    const failure = new Error('thrown synchronously');

    await expect(
      mapWithConcurrency(['a'], 1, () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
  });

  it('stops scheduling after an abort and rejects with its reason', async () => {
    const items = ['a', 'b'];
    const held = createHeldMap(items);
    const controller = new AbortController();
    const reason = new Error('the caller left');

    const mapped = mapWithConcurrency(items, 1, held.map, { signal: controller.signal });
    controller.abort(reason);
    held.settle('a');

    await expect(mapped).rejects.toBe(reason);
    expect(held.started).toEqual(['a']);
  });

  it('maps an empty list to an empty list', async () => {
    await expect(mapWithConcurrency([], 4, async (item) => item)).resolves.toEqual([]);
  });

  it.each([0, -1, 1.5, Number.NaN])('refuses the limit %s instead of skipping every item', async (limit) => {
    await expect(mapWithConcurrency(['a'], limit, async (item) => item)).rejects.toBeInstanceOf(RangeError);
  });
});
