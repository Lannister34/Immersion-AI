import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { settlesWithin } from './settles-within.js';

const never = new Promise<never>(() => undefined);

describe('settlesWithin', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['resolves', () => Promise.resolve('готово')],
    ['rejects', () => Promise.reject(new Error('сбой'))],
  ])('answers yes and leaves no timer behind once the promise %s', async (_outcome, start) => {
    const { signal } = new AbortController();

    await expect(settlesWithin(start(), { signal, timeoutMs: 5_000 })).resolves.toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('answers no at the time limit, not before', async () => {
    const onAnswer = vi.fn<(settled: boolean) => void>();
    void settlesWithin(never, { signal: new AbortController().signal, timeoutMs: 5_000 }).then(onAnswer);

    await vi.advanceTimersByTimeAsync(4_999);
    expect(onAnswer).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(onAnswer.mock.calls).toEqual([[false]]);
  });

  it('answers no at once and leaves no timer behind when it is aborted, before the wait or during it', async () => {
    const controller = new AbortController();
    const waiting = settlesWithin(never, { signal: controller.signal, timeoutMs: 5_000 });

    controller.abort();

    await expect(waiting).resolves.toBe(false);
    await expect(settlesWithin(never, { signal: controller.signal, timeoutMs: 5_000 })).resolves.toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
