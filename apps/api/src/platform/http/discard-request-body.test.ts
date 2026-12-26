import { PassThrough } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { discardRequestBody } from './discard-request-body.js';

describe('discardRequestBody', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function startDiscarding(body: PassThrough, signal = new AbortController().signal) {
    const onDone = vi.fn<() => void>();
    const done = discardRequestBody(body, { signal, silenceTimeoutMs: 10_000 }).then(onDone);

    return { done, onDone };
  }

  it('reads a body to its end and keeps nothing of it', async () => {
    const body = new PassThrough({ highWaterMark: 16 });
    const { done } = startDiscarding(body);

    body.end(Buffer.alloc(1024));
    await done;

    expect(body.readableEnded).toBe(true);
    expect(body.readableLength).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reads a body that keeps arriving to its end, however long the whole upload takes', async () => {
    const body = new PassThrough();
    const { done, onDone } = startDiscarding(body);

    for (let chunk = 0; chunk < 5; chunk += 1) {
      body.write('кусок');
      await vi.advanceTimersByTimeAsync(9_999);
    }

    expect(onDone).not.toHaveBeenCalled();
    body.end();
    await done;

    expect(body.readableEnded).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on a body that never ends once it has been silent for the time limit', async () => {
    const body = new PassThrough();
    const { done, onDone } = startDiscarding(body);

    await vi.advanceTimersByTimeAsync(6_000);
    body.write('начало');
    await vi.advanceTimersByTimeAsync(9_999);
    expect(onDone).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await done;

    expect(body.readableEnded).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops waiting when the client leaves, whether its body breaks off or its signal aborts', async () => {
    const brokenOff = new PassThrough();
    const broken = startDiscarding(brokenOff);
    const controller = new AbortController();
    const aborted = startDiscarding(new PassThrough(), controller.signal);

    brokenOff.destroy(new Error('aborted'));
    controller.abort();
    await Promise.all([broken.done, aborted.done]);

    expect(vi.getTimerCount()).toBe(0);
  });
});
