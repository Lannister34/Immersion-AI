import { onTestFinished, vi } from 'vitest';

import { FakeEventSource } from './fake-event-source';

export interface EventSourceStub {
  latest: () => FakeEventSource;
  opened: readonly FakeEventSource[];
}

export function stubEventSource(): EventSourceStub {
  const opened: FakeEventSource[] = [];

  class RecordedEventSource extends FakeEventSource {
    constructor(url: string) {
      super(url);
      opened.push(this);
    }
  }

  vi.stubGlobal('EventSource', RecordedEventSource);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });

  return {
    latest: () => {
      const stream = opened.at(-1);
      if (stream === undefined) {
        throw new Error('No event stream was opened.');
      }
      return stream;
    },
    opened,
  };
}
