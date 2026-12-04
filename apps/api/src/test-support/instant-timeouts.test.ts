import { describe, expect, it } from 'vitest';

import { createDeferred } from './deferred.js';
import { useInstantTimeouts } from './instant-timeouts.js';

describe('useInstantTimeouts', () => {
  it('runs each timeout callback without waiting its delay and records the delays in order', async () => {
    const delays = useInstantTimeouts();
    const fired: number[] = [];
    const bothFired = createDeferred();

    setTimeout(() => fired.push(1), 60_000);
    setTimeout(() => {
      fired.push(2);
      bothFired.resolve();
    }, 800);
    await bothFired.promise;

    expect(delays).toEqual([60_000, 800]);
    expect(fired).toEqual([1, 2]);
  });
});
