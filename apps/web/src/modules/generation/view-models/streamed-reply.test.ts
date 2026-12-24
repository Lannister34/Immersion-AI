import { describe, expect, it } from 'vitest';

import {
  EMPTY_STREAMED_REPLY_BUFFER,
  reduceStreamedReply,
  type StreamedReplyEvent,
  streamedReplyOf,
} from './streamed-reply';

const JOB = 'job-1';
const NEXT_JOB = 'job-2';

function replay(events: StreamedReplyEvent[]) {
  return events.reduce(reduceStreamedReply, EMPTY_STREAMED_REPLY_BUFFER);
}

function reply(jobId: string, delta: string): StreamedReplyEvent {
  return { channel: 'reply', delta, jobId, type: 'delta' };
}

function reasoning(jobId: string, delta: string): StreamedReplyEvent {
  return { channel: 'reasoning', delta, jobId, type: 'delta' };
}

describe('reduceStreamedReply', () => {
  it('keeps reasoning and reply deltas on their own channels', () => {
    expect(
      replay([
        { jobId: JOB, type: 'opened' },
        reasoning(JOB, 'Думаю'),
        reply(JOB, 'Привет'),
        reasoning(JOB, ' дальше'),
      ]),
    ).toEqual({ jobId: JOB, reasoning: 'Думаю дальше', reply: 'Привет' });
  });

  it('joins reply deltas in the order they arrive', () => {
    expect(
      replay([{ jobId: JOB, type: 'opened' }, reply(JOB, 'Пер'), reply(JOB, 'вый '), reply(JOB, 'кусок.')]).reply,
    ).toBe('Первый кусок.');
  });

  it('clears both channels when the reply finishes', () => {
    expect(
      replay([
        { jobId: JOB, type: 'opened' },
        reasoning(JOB, 'Думаю'),
        reply(JOB, 'Привет'),
        { jobId: JOB, type: 'finished' },
      ]),
    ).toEqual({ jobId: JOB, reasoning: '', reply: '' });
  });

  it('a new job starts from an empty buffer even when the previous job never finished', () => {
    expect(
      replay([
        { jobId: JOB, type: 'opened' },
        reasoning(JOB, 'Старая мысль'),
        reply(JOB, 'Старый обрывок'),
        { jobId: NEXT_JOB, type: 'opened' },
        reply(NEXT_JOB, 'Новый ответ'),
      ]),
    ).toEqual({ jobId: NEXT_JOB, reasoning: '', reply: 'Новый ответ' });
  });

  it('opening the same job again keeps the text it already streamed', () => {
    expect(
      replay([
        { jobId: JOB, type: 'opened' },
        reply(JOB, 'Привет'),
        { jobId: JOB, type: 'opened' },
        reply(JOB, ', маяк'),
      ]).reply,
    ).toBe('Привет, маяк');
  });

  it('late events of another job change nothing', () => {
    const buffer = replay([{ jobId: NEXT_JOB, type: 'opened' }, reply(NEXT_JOB, 'Новый')]);

    expect(reduceStreamedReply(buffer, reply(JOB, 'Старый'))).toBe(buffer);
    expect(reduceStreamedReply(buffer, { jobId: JOB, type: 'finished' })).toBe(buffer);
  });
});

describe('streamedReplyOf', () => {
  const buffer = replay([{ jobId: JOB, type: 'opened' }, reply(JOB, 'Привет')]);

  it('gives the streamed text to its own job only', () => {
    expect(streamedReplyOf(buffer, JOB).reply).toBe('Привет');
    expect(streamedReplyOf(buffer, NEXT_JOB)).toEqual({ reasoning: '', reply: '' });
    expect(streamedReplyOf(buffer, undefined)).toEqual({ reasoning: '', reply: '' });
  });
});
