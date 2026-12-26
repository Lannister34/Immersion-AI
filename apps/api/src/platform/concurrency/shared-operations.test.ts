import { describe, expect, it, onTestFinished } from 'vitest';

import { createDeferred } from '../../test-support/deferred.js';
import { createSharedOperations } from './shared-operations.js';

function heldOperation() {
  const answers = [createDeferred<() => string>(), createDeferred<() => string>()];
  const signals: AbortSignal[] = [];

  return {
    signals,
    settle: (run: number, outcome: () => string): void => answers[run]?.resolve(outcome),
    start: async (signal: AbortSignal): Promise<string> => {
      const answer = answers[signals.length];
      signals.push(signal);
      const outcome = await answer?.promise;

      return outcome ? outcome() : 'never held';
    },
  };
}

function fail(failure: Error): () => string {
  return () => {
    throw failure;
  };
}

describe('createSharedOperations', () => {
  it('runs one operation for everyone who joins the same key while it runs', async () => {
    const shared = createSharedOperations<string, string>();
    const operation = heldOperation();

    const joined = [shared.join('a', operation.start), shared.join('a', operation.start)];
    operation.settle(0, () => 'готово');

    await expect(Promise.all(joined)).resolves.toEqual(['готово', 'готово']);
    expect(operation.signals).toHaveLength(1);
  });

  it('runs operations of different keys side by side', async () => {
    const shared = createSharedOperations<string, string>();

    await expect(
      Promise.all([shared.join('a', async () => 'первый'), shared.join('b', async () => 'второй')]),
    ).resolves.toEqual(['первый', 'второй']);
  });

  it('starts anew after the operation has settled, whether it succeeded or failed', async () => {
    const shared = createSharedOperations<string, string>();
    const failure = new Error('failed');

    await expect(shared.join('a', () => Promise.reject(failure))).rejects.toBe(failure);
    await expect(shared.join('a', async () => 'первый')).resolves.toBe('первый');
    await expect(shared.join('a', async () => 'второй')).resolves.toBe('второй');
  });

  it('a caller that leaves gets its own reason and does not fail the one still waiting', async () => {
    const shared = createSharedOperations<string, string>();
    const operation = heldOperation();
    const leaver = new AbortController();
    const stayer = new AbortController();
    const reason = new Error('the first caller left');

    const left = shared.join('a', operation.start, leaver.signal);
    const stayed = shared.join('a', operation.start, stayer.signal);
    leaver.abort(reason);

    await expect(left).rejects.toBe(reason);
    expect(operation.signals[0]?.aborted).toBe(false);

    operation.settle(0, () => 'готово');
    await expect(stayed).resolves.toBe('готово');
  });

  it('aborts the operation once its last caller leaves, and the next caller starts a new one', async () => {
    const shared = createSharedOperations<string, string>();
    const operation = heldOperation();
    const callers = [new AbortController(), new AbortController()];
    const unhandled: unknown[] = [];
    const recordUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', recordUnhandled);
    onTestFinished(() => {
      process.off('unhandledRejection', recordUnhandled);
    });

    const joined = callers.map(({ signal }) => shared.join('a', operation.start, signal));
    for (const caller of callers) {
      caller.abort();
    }
    await Promise.allSettled(joined);
    expect(operation.signals[0]?.aborted).toBe(true);

    const next = shared.join('a', operation.start);
    operation.settle(0, fail(new Error('aborted late')));
    await new Promise((resolve) => setImmediate(resolve));
    operation.settle(1, () => 'готово');

    await expect(next).resolves.toBe('готово');
    expect(operation.signals[1]?.aborted).toBe(false);
    expect(unhandled).toEqual([]);
  });

  it('does not start for a caller that has already left', async () => {
    const shared = createSharedOperations<string, string>();
    const operation = heldOperation();
    const reason = new Error('gone before the call');

    await expect(shared.join('a', operation.start, AbortSignal.abort(reason))).rejects.toBe(reason);
    expect(operation.signals).toEqual([]);
  });
});
