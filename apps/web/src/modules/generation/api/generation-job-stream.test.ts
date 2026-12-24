import type { GenerationJobEvent } from '@immersion/contracts/generation';
import { describe, expect, it } from 'vitest';

import type { FakeEventSource } from '../../../test-support/fake-event-source';
import { buildRunningJob } from '../../../test-support/generation-job-fixture';
import { stubEventSource } from '../../../test-support/stub-event-source';
import { openGenerationJobStream } from './generation-job-stream';
import type { InvalidGenerationJobEvent } from './parse-generation-job-event';

const JOB_ID = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b';
const JOB = buildRunningJob('chat-1', JOB_ID);

interface OpenedStream {
  close: () => void;
  events: GenerationJobEvent[];
  invalid: InvalidGenerationJobEvent[];
  lostConnections: () => number;
  source: FakeEventSource;
}

function openStream(): OpenedStream {
  const eventSources = stubEventSource();
  const events: GenerationJobEvent[] = [];
  const invalid: InvalidGenerationJobEvent[] = [];
  let lost = 0;
  const close = openGenerationJobStream(JOB_ID, {
    onConnectionLost: () => {
      lost += 1;
    },
    onEvent: (event) => events.push(event),
    onInvalidEvent: (problem) => invalid.push(problem),
  });

  return { close, events, invalid, lostConnections: () => lost, source: eventSources.latest() };
}

describe('openGenerationJobStream', () => {
  it('delivers each event once and in order', () => {
    const { events, invalid, source } = openStream();

    source.emit('generation.job.snapshot', { job: JOB });
    source.emit('chat.reply.delta', { channel: 'reply', delta: 'Привет', job: JOB });
    source.emit('generation.job.updated', { job: { ...JOB, status: 'completed' } });

    expect(events.map((event) => event.type)).toEqual([
      'generation.job.snapshot',
      'chat.reply.delta',
      'generation.job.updated',
    ]);
    expect(invalid).toEqual([]);
  });

  it('reports malformed events without their content and still delivers the next one', () => {
    const { events, invalid, source } = openStream();

    source.emitText('chat.reply.delta', '{"delta":"Тайна маяка');
    source.emit('chat.reply.delta', { channel: 'whisper', delta: 'Тайна маяка', job: JOB });
    source.emitText('generation.job.updated', 'null');
    source.emit('chat.reply.delta', { channel: 'reply', delta: 'Привет', job: JOB });

    expect(invalid).toEqual([
      { reason: 'the data is not JSON', type: 'chat.reply.delta' },
      { reason: 'the contract refuses channel', type: 'chat.reply.delta' },
      { reason: 'the contract refuses (root)', type: 'generation.job.updated' },
    ]);
    expect(events).toEqual([{ channel: 'reply', delta: 'Привет', job: JOB, type: 'chat.reply.delta' }]);
  });

  it('a failed stream is closed and reports a lost connection', () => {
    const { lostConnections, source } = openStream();

    source.fail();

    expect(source.isClosed).toBe(true);
    expect(lostConnections()).toBe(1);
  });

  it('closing the stream reports nothing', () => {
    const { close, lostConnections, source } = openStream();

    close();

    expect(source.isClosed).toBe(true);
    expect(lostConnections()).toBe(0);
  });
});
