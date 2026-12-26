import { setImmediate } from 'node:timers/promises';

import type { ChatSessionDto } from '@immersion/contracts/chats';
import { describe, expect, it, vi } from 'vitest';

import { createDeferred } from '../../../test-support/deferred.js';
import { waitForSettledGenerationJob } from '../../../test-support/generation-jobs.js';
import { InMemoryChatSessions } from '../../../test-support/in-memory-chat-sessions.js';
import { createManualClock } from '../../../test-support/manual-clock.js';
import { InMemoryGenerationJobRegistry } from '../infrastructure/in-memory-generation-job-registry.js';
import { type ChatReplyJobSpec, launchChatReplyJob } from './chat-reply-job-launcher.js';
import { ActiveGenerationJobExistsError } from './generation-job-registry.js';

const CHAT_ID = 'launched-chat';
const CREATED_AT = '2026-03-01T09:00:00.000Z';

function sessionOf(chatId: string): ChatSessionDto {
  return new InMemoryChatSessions().create(chatId, CREATED_AT);
}

describe('launchChatReplyJob', () => {
  it('reserves the job, then prepares, and completes from the prepared session', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const prepared = sessionOf(CHAT_ID);
    const completeGate = createDeferred();
    const completedFrom: ChatSessionDto[] = [];
    let jobsAtPrepare: string[] = [];

    const started = await launchChatReplyJob(registry, {
      chatId: CHAT_ID,
      complete: async (session) => {
        completedFrom.push(session);
        await completeGate.promise;

        return session;
      },
      prepare: async () => {
        jobsAtPrepare = registry.list({ chatId: CHAT_ID }).map(({ id }) => id);

        return prepared;
      },
    });
    const settled = waitForSettledGenerationJob(registry, started.job.id);
    completeGate.resolve();

    expect(started).toMatchObject({ job: { chatId: CHAT_ID, status: 'queued' }, session: prepared });
    expect(jobsAtPrepare).toEqual([started.job.id]);
    expect(await settled).toMatchObject({ error: null, status: 'completed' });
    expect(completedFrom).toEqual([prepared]);
  });

  it('a failed prepare fails the reserved job and is rethrown, and the chat can start again', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const failure = new Error('Диск переполнен.');
    const complete = vi.fn<ChatReplyJobSpec['complete']>(async (session) => session);

    await expect(
      launchChatReplyJob(registry, { chatId: CHAT_ID, complete, prepare: () => Promise.reject(failure) }),
    ).rejects.toBe(failure);

    expect(registry.list({ chatId: CHAT_ID })).toEqual([
      expect.objectContaining({ error: { code: 'generation_failed', message: 'Диск переполнен.' }, status: 'failed' }),
    ]);
    expect(complete).not.toHaveBeenCalled();

    const next = await launchChatReplyJob(registry, {
      chatId: CHAT_ID,
      complete,
      prepare: async () => sessionOf(CHAT_ID),
    });
    await setImmediate();
    expect(registry.get(next.job.id)).toMatchObject({ error: null, status: 'completed' });
  });

  it('a launch while the chat has an active job is refused before it prepares anything', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const firstWrite = createDeferred<ChatSessionDto>();
    const prepareSecond = vi.fn<ChatReplyJobSpec['prepare']>(async () => sessionOf(CHAT_ID));
    const complete: ChatReplyJobSpec['complete'] = async (session) => session;

    const first = launchChatReplyJob(registry, { chatId: CHAT_ID, complete, prepare: () => firstWrite.promise });

    await expect(
      launchChatReplyJob(registry, { chatId: CHAT_ID, complete, prepare: prepareSecond }),
    ).rejects.toBeInstanceOf(ActiveGenerationJobExistsError);
    expect(prepareSecond).not.toHaveBeenCalled();

    firstWrite.resolve(sessionOf(CHAT_ID));
    const { job } = await first;
    expect(registry.list({ chatId: CHAT_ID }).map(({ id }) => id)).toEqual([job.id]);
  });

  it('a cancel during the first write lets the write finish and never asks for a reply', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const firstWrite = createDeferred<ChatSessionDto>();
    const complete = vi.fn<ChatReplyJobSpec['complete']>(async (session) => session);
    const prepared = sessionOf(CHAT_ID);

    const starting = launchChatReplyJob(registry, { chatId: CHAT_ID, complete, prepare: () => firstWrite.promise });
    const [reserved] = registry.list({ chatId: CHAT_ID });
    registry.cancel(reserved?.id ?? '');
    firstWrite.resolve(prepared);
    const started = await starting;
    await setImmediate();

    expect(started.session).toEqual(prepared);
    expect(registry.get(started.job.id)).toMatchObject({ error: null, status: 'canceled' });
    expect(complete).not.toHaveBeenCalled();
  });
});
