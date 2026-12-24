import { describe, expect, it, vi } from 'vitest';

import { createStreamedReplyStore } from './streamed-reply-store';

describe('createStreamedReplyStore', () => {
  it('notifies a subscriber of every change until it unsubscribes', () => {
    const store = createStreamedReplyStore();
    const listener = vi.fn<() => void>();
    const unsubscribe = store.subscribe(listener);

    store.dispatch({ jobId: 'job-1', type: 'opened' });
    store.dispatch({ channel: 'reply', delta: 'Привет', jobId: 'job-1', type: 'delta' });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.read().reply).toBe('Привет');

    unsubscribe();
    store.dispatch({ channel: 'reply', delta: '!', jobId: 'job-1', type: 'delta' });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('keeps the same snapshot and stays silent when an event changes nothing', () => {
    const store = createStreamedReplyStore();
    store.dispatch({ jobId: 'job-2', type: 'opened' });
    const snapshot = store.read();
    const listener = vi.fn<() => void>();
    store.subscribe(listener);

    store.dispatch({ channel: 'reply', delta: 'Старый', jobId: 'job-1', type: 'delta' });

    expect(store.read()).toBe(snapshot);
    expect(listener).not.toHaveBeenCalled();
  });
});
