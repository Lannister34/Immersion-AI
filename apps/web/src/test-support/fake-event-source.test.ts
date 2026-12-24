import { describe, expect, it, vi } from 'vitest';

import { FakeEventSource } from './fake-event-source';

function openWatched() {
  const source = new FakeEventSource('/api/events');
  const onMessage = vi.fn<(event: Event) => void>();
  const onError = vi.fn<() => void>();
  source.addEventListener('note', onMessage);
  source.onerror = onError;

  return { onError, onMessage, source };
}

describe('FakeEventSource', () => {
  it('an open stream delivers events to the listeners of their type and reports a failure', () => {
    const { onError, onMessage, source } = openWatched();

    source.emit('note', { text: 'Маяк' });
    source.emit('other', { text: 'Гавань' });
    source.fail();

    expect(onMessage.mock.calls.map(([event]) => event)).toEqual([
      expect.objectContaining({ data: '{"text":"Маяк","type":"note"}', type: 'note' }),
    ]);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('a closed stream delivers neither events nor errors', () => {
    const { onError, onMessage, source } = openWatched();

    source.close();
    source.emit('note', { text: 'Маяк' });
    source.emitText('note', 'не JSON');
    source.fail();

    expect(onMessage).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });
});
