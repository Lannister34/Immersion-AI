import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { GenerationJobDto, GenerationJobEvent } from '@immersion/contracts/generation';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { RenameStillLockedError } from '../../../platform/storage/rename-with-retry.js';
import { createDeferred } from '../../../test-support/deferred.js';
import { waitForSettledGenerationJob } from '../../../test-support/generation-jobs.js';
import { InMemoryChatSessions } from '../../../test-support/in-memory-chat-sessions.js';
import { createManualClock } from '../../../test-support/manual-clock.js';
import { InMemoryGenerationJobRegistry } from './in-memory-generation-job-registry.js';

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function countTimersKeepingProcessAlive() {
  return process.getActiveResourcesInfo().filter((resource) => resource === 'Timeout').length;
}

describe('InMemoryGenerationJobRegistry eviction', () => {
  it('does not keep the process alive while a finished job waits for eviction', () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const job = registry.createChatReplyJob({
      chatId: 'chat-0',
      command: { chatId: 'chat-0', message: 'hi', mode: 'reply' },
    });
    const timersBeforeFinish = countTimersKeepingProcessAlive();

    registry.fail(job.id, new Error('boom'));

    expect(registry.get(job.id)?.status).toBe('failed');
    expect(countTimersKeepingProcessAlive()).toBe(timersBeforeFinish);

    const referencedTimer = setTimeout(() => undefined, 60_000);
    expect(countTimersKeepingProcessAlive()).toBe(timersBeforeFinish + 1);
    clearTimeout(referencedTimer);
  });

  it('evicts failed jobs after the configured TTL', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock(), finishedJobTtlMs: 20 });
    const job = registry.createChatReplyJob({
      chatId: 'chat-1',
      command: { chatId: 'chat-1', message: 'hi', mode: 'reply' },
    });

    registry.fail(job.id, new Error('boom'));
    expect(registry.get(job.id)?.status).toBe('failed');

    await wait(60);

    expect(registry.get(job.id)).toBeNull();
    expect(registry.list()).toHaveLength(0);
  });

  it('evicts canceled jobs after the configured TTL', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock(), finishedJobTtlMs: 20 });
    const job = registry.createChatReplyJob({
      chatId: 'chat-2',
      command: { chatId: 'chat-2', message: 'hi', mode: 'reply' },
    });

    registry.cancel(job.id);
    expect(registry.get(job.id)?.status).toBe('canceled');

    await wait(60);

    expect(registry.get(job.id)).toBeNull();
  });

  it('keeps active jobs alive', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock(), finishedJobTtlMs: 20 });
    const job = registry.createChatReplyJob({
      chatId: 'chat-3',
      command: { chatId: 'chat-3', message: 'hi', mode: 'reply' },
    });

    await wait(60);

    expect(registry.get(job.id)?.status).toBe('queued');
  });
});

describe('InMemoryGenerationJobRegistry activity', () => {
  it('reports an active job while one is queued, and none once every job has settled', () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });

    expect(registry.hasActiveJob()).toBe(false);

    const first = registry.createChatReplyJob({
      chatId: 'chat-a',
      command: { chatId: 'chat-a', message: 'hi', mode: 'reply' },
    });
    const second = registry.createChatReplyJob({
      chatId: 'chat-b',
      command: { chatId: 'chat-b', message: 'hi', mode: 'reply' },
    });

    expect(registry.hasActiveJob()).toBe(true);

    registry.fail(first.id, new Error('boom'));

    expect(registry.hasActiveJob()).toBe(true);

    registry.cancel(second.id);

    expect(registry.hasActiveJob()).toBe(false);
  });
});

describe('InMemoryGenerationJobRegistry failures', () => {
  it('reports a chat save that Windows kept locked as the platform storage_file_busy problem, without its paths', () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const job = registry.createChatReplyJob({
      chatId: 'chat-locked',
      command: { chatId: 'chat-locked', message: 'привет', mode: 'reply' },
    });
    const lock = Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });

    const failed = registry.fail(
      job.id,
      new RenameStillLockedError(
        'D:/Данные/chats/.chat-locked.jsonl.1.tmp',
        'D:/Данные/chats/chat-locked.jsonl',
        6,
        lock,
      ),
    );

    expect(failed?.error).toEqual({
      code: 'storage_file_busy',
      message: 'Файл занят другой программой, и записать его не удалось. Повторите попытку через несколько секунд.',
    });
  });
});

describe('InMemoryGenerationJobRegistry deltas', () => {
  it('stops relaying deltas once the job is canceled, so subscribers end on the canceled status', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const job = registry.createChatReplyJob({
      chatId: 'chat-4',
      command: { chatId: 'chat-4', message: 'hi', mode: 'reply' },
    });
    const events: GenerationJobEvent[] = [];
    registry.subscribe(job.id, (event) => events.push(event));
    let publishReply: (delta: string) => void = () => undefined;
    let abortRunner: () => void = () => undefined;
    const runnerStarted = new Promise<void>((resolveStarted) => {
      registry.runChatReplyJob(job.id, ({ publishDelta }) => {
        publishReply = (delta) => publishDelta(delta, 'reply');
        resolveStarted();

        return new Promise<ChatSessionDto>((_resolve, reject) => {
          abortRunner = () => reject(new DOMException('Generation was canceled.', 'AbortError'));
        });
      });
    });

    await runnerStarted;
    publishReply('Пер');
    registry.cancel(job.id);
    publishReply('вый');
    abortRunner();
    await new Promise((resolve) => setImmediate(resolve));

    expect(events.flatMap((event) => (event.type === 'chat.reply.delta' ? [event.delta] : []))).toEqual(['Пер']);
    expect(events.at(-1)).toMatchObject({ job: { status: 'canceled' }, type: 'generation.job.updated' });
  });
});

describe('InMemoryGenerationJobRegistry clock', () => {
  it('stamps createdAt, startedAt and completedAt from the injected clock', async () => {
    const clock = createManualClock({ start: new Date('2026-03-01T10:00:00.000Z'), stepMs: 0 });
    const registry = new InMemoryGenerationJobRegistry({ clock });
    const session = new InMemoryChatSessions().create('chat-5', '2026-03-01T09:00:00.000Z');
    const job = registry.createChatReplyJob({
      chatId: 'chat-5',
      command: { chatId: 'chat-5', message: 'hi', mode: 'reply' },
    });
    const completed = new Promise<GenerationJobDto>((resolve) => {
      registry.subscribe(job.id, (event) => {
        if (event.type === 'generation.job.updated' && event.job.status === 'completed') {
          resolve(event.job);
        }
      });
    });
    clock.advance(1_000);

    registry.runChatReplyJob(job.id, () => {
      clock.advance(2_000);

      return Promise.resolve(session);
    });

    expect(job).toMatchObject({ createdAt: '2026-03-01T10:00:00.000Z', updatedAt: '2026-03-01T10:00:00.000Z' });
    expect(await completed).toMatchObject({
      completedAt: '2026-03-01T10:00:03.000Z',
      createdAt: '2026-03-01T10:00:00.000Z',
      startedAt: '2026-03-01T10:00:01.000Z',
      updatedAt: '2026-03-01T10:00:03.000Z',
    });
  });
});

interface HeldPersist {
  readonly signal: Promise<AbortSignal>;
  readonly started: Promise<void>;
  release(): void;
}

function runJobWithHeldPersist(
  registry: InMemoryGenerationJobRegistry,
  jobId: string,
  session: ChatSessionDto,
): HeldPersist {
  const held = createDeferred();
  const signal = createDeferred<AbortSignal>();
  const started = createDeferred();

  registry.runChatReplyJob(jobId, ({ commit, signal: runnerSignal }) => {
    signal.resolve(runnerSignal);

    return commit(() => {
      started.resolve();

      return held.promise.then(() => session);
    });
  });

  return { release: () => held.resolve(), signal: signal.promise, started: started.promise };
}

describe('InMemoryGenerationJobRegistry commit', () => {
  it('lets a reply being persisted finish when cancel arrives mid-commit', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const session = new InMemoryChatSessions().create('чат-сохранение', '2026-03-01T09:00:00.000Z');
    const job = registry.createChatReplyJob({
      chatId: 'чат-сохранение',
      command: { chatId: 'чат-сохранение', message: 'Привет', mode: 'reply' },
    });
    const events: GenerationJobEvent[] = [];
    registry.subscribe(job.id, (event) => events.push(event));
    const settled = waitForSettledGenerationJob(registry, job.id);
    const persist = runJobWithHeldPersist(registry, job.id, session);

    await persist.started;

    expect(registry.cancel(job.id)?.status).toBe('running');
    expect(registry.get(job.id)?.status).toBe('running');
    expect((await persist.signal).aborted).toBe(false);

    persist.release();

    expect(await settled).toMatchObject({ error: null, status: 'completed' });
    expect(events.filter((event) => event.type === 'chat.session.updated')).toEqual([
      expect.objectContaining({ job: expect.objectContaining({ status: 'completed' }), session }),
    ]);
    expect(events.some((event) => event.job.status === 'canceled')).toBe(false);
  });

  it('keeps a job that has saved its reply running through a cancel until its runner returns', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const session = new InMemoryChatSessions().create('чат-после-записи', '2026-03-01T09:00:00.000Z');
    const job = registry.createChatReplyJob({
      chatId: 'чат-после-записи',
      command: { chatId: 'чат-после-записи', message: 'Привет', mode: 'reply' },
    });
    const events: GenerationJobEvent[] = [];
    registry.subscribe(job.id, (event) => events.push(event));
    const settled = waitForSettledGenerationJob(registry, job.id);
    const runnerSignal = createDeferred<AbortSignal>();
    const persisted = createDeferred();
    const afterPersist = createDeferred();
    registry.runChatReplyJob(job.id, async ({ commit, signal }) => {
      runnerSignal.resolve(signal);
      const saved = await commit(() => Promise.resolve(session));
      persisted.resolve();
      await afterPersist.promise;

      return saved;
    });

    await persisted.promise;

    expect(registry.cancel(job.id)?.status).toBe('running');
    expect((await runnerSignal.promise).aborted).toBe(false);

    afterPersist.resolve();

    expect(await settled).toMatchObject({ error: null, status: 'completed' });
    expect(events.filter((event) => event.type === 'chat.session.updated')).toEqual([
      expect.objectContaining({ job: expect.objectContaining({ status: 'completed' }), session }),
    ]);
    expect(events.some((event) => event.job.status === 'canceled')).toBe(false);
  });

  it('refuses to start a commit after cancel', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const session = new InMemoryChatSessions().create('чат-отмена', '2026-03-01T09:00:00.000Z');
    const job = registry.createChatReplyJob({
      chatId: 'чат-отмена',
      command: { chatId: 'чат-отмена', message: 'Привет', mode: 'reply' },
    });
    const events: GenerationJobEvent[] = [];
    registry.subscribe(job.id, (event) => events.push(event));
    const persist = vi.fn(() => Promise.resolve(session));
    const commitOutcome = new Promise<unknown>((resolveOutcome) => {
      registry.runChatReplyJob(job.id, async ({ commit }) => {
        registry.cancel(job.id);

        try {
          return await commit(persist);
        } catch (error) {
          resolveOutcome(error);
          throw error;
        }
      });
    });

    const error = await commitOutcome;
    await new Promise((resolve) => setImmediate(resolve));

    expect(error).toBeInstanceOf(DOMException);
    expect((error as DOMException).name).toBe('AbortError');
    expect(persist).not.toHaveBeenCalled();
    expect(registry.get(job.id)).toMatchObject({ error: null, status: 'canceled' });
    expect(events.some((event) => event.type === 'chat.session.updated')).toBe(false);
    expect(events.at(-1)).toMatchObject({ job: { status: 'canceled' }, type: 'generation.job.updated' });
  });

  it('reports a write that fails after a mid-commit cancel as failed, not canceled', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const job = registry.createChatReplyJob({
      chatId: 'чат-сбой',
      command: { chatId: 'чат-сбой', message: 'Привет', mode: 'reply' },
    });
    const events: GenerationJobEvent[] = [];
    registry.subscribe(job.id, (event) => events.push(event));
    const settled = waitForSettledGenerationJob(registry, job.id);
    let failWrite: (error: Error) => void = () => undefined;
    const started = createDeferred();
    registry.runChatReplyJob(job.id, ({ commit }) =>
      commit(
        () =>
          new Promise<ChatSessionDto>((_resolve, reject) => {
            failWrite = reject;
            started.resolve();
          }),
      ),
    );

    await started.promise;

    expect(registry.cancel(job.id)?.status).toBe('running');

    failWrite(new Error('Диск переполнен.'));

    expect(await settled).toMatchObject({
      error: { code: 'generation_failed', message: 'Диск переполнен.' },
      status: 'failed',
    });
    expect(events.some((event) => event.job.status === 'canceled')).toBe(false);
  });

  it('lets a reply being persisted finish when the registry closes mid-commit', async () => {
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const session = new InMemoryChatSessions().create('чат-закрытие', '2026-03-01T09:00:00.000Z');
    const job = registry.createChatReplyJob({
      chatId: 'чат-закрытие',
      command: { chatId: 'чат-закрытие', message: 'Привет', mode: 'reply' },
    });
    const settled = waitForSettledGenerationJob(registry, job.id);
    const persist = runJobWithHeldPersist(registry, job.id, session);

    await persist.started;
    registry.close();

    expect(registry.get(job.id)?.status).toBe('running');
    expect((await persist.signal).aborted).toBe(false);

    persist.release();

    expect(await settled).toMatchObject({ error: null, status: 'completed' });
  });
});

describe('InMemoryGenerationJobRegistry close', () => {
  it('cancels active jobs, aborts their runners and clears the eviction timers', async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const registry = new InMemoryGenerationJobRegistry({ clock: createManualClock() });
    const finished = registry.createChatReplyJob({
      chatId: 'chat-6',
      command: { chatId: 'chat-6', message: 'hi', mode: 'reply' },
    });
    registry.fail(finished.id, new Error('boom'));
    const active = registry.createChatReplyJob({
      chatId: 'chat-7',
      command: { chatId: 'chat-7', message: 'hi', mode: 'reply' },
    });
    const events: GenerationJobEvent[] = [];
    registry.subscribe(active.id, (event) => events.push(event));
    const runnerSignal = new Promise<AbortSignal>((resolveSignal) => {
      registry.runChatReplyJob(active.id, ({ signal }) => {
        resolveSignal(signal);

        return new Promise<ChatSessionDto>(() => undefined);
      });
    });
    const signal = await runnerSignal;

    expect(vi.getTimerCount()).toBe(1);

    registry.close();

    expect(signal.aborted).toBe(true);
    expect(registry.get(active.id)?.status).toBe('canceled');
    expect(events.at(-1)).toMatchObject({ job: { id: active.id, status: 'canceled' }, type: 'generation.job.updated' });
    expect(vi.getTimerCount()).toBe(0);
  });
});
