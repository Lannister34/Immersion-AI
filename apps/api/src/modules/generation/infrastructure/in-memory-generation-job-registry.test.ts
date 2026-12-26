import { setImmediate } from 'node:timers/promises';

import type { ChatSessionDto } from '@immersion/contracts/chats';
import {
  type GenerationJobDto,
  GenerationJobDtoSchema,
  type GenerationJobEvent,
} from '@immersion/contracts/generation';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { RenameStillLockedError } from '../../../platform/storage/rename-with-retry.js';
import { createCapturingLogger, type LogLine } from '../../../test-support/capturing-logger.js';
import { createGenerationJobRegistry } from '../../../test-support/create-generation-job-registry.js';
import { createDeferred } from '../../../test-support/deferred.js';
import { waitForSettledGenerationJob } from '../../../test-support/generation-jobs.js';
import { InMemoryChatSessions } from '../../../test-support/in-memory-chat-sessions.js';
import { createManualClock } from '../../../test-support/manual-clock.js';
import { ChatNotFoundError } from '../../chats/index.js';
import { ProviderGenerationError } from '../application/generation-errors.js';
import type { InMemoryGenerationJobRegistry } from './in-memory-generation-job-registry.js';

const UNEXPECTED_FAILURE = { code: 'generation_failed', message: 'Генерация не удалась — подробности в логе API.' };

interface FailedRun {
  readonly events: readonly GenerationJobEvent[];
  readonly job: GenerationJobDto;
  readonly lines: readonly LogLine[];
}

async function failRunWith(
  error: unknown,
  options: Parameters<typeof createGenerationJobRegistry>[0] = {},
): Promise<FailedRun> {
  const { lines, logger } = createCapturingLogger();
  const registry = createGenerationJobRegistry({ logger, ...options });
  const { id } = registry.createChatReplyJob({ chatId: 'lighthouse' });
  const events: GenerationJobEvent[] = [];
  registry.subscribe(id, (event) => events.push(event));
  const settled = waitForSettledGenerationJob(registry, id);
  registry.runChatReplyJob(id, () => Promise.reject(error));

  return { events, job: await settled, lines };
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function countTimersKeepingProcessAlive() {
  return process.getActiveResourcesInfo().filter((resource) => resource === 'Timeout').length;
}

describe('InMemoryGenerationJobRegistry eviction', () => {
  it('does not keep the process alive while a finished job waits for eviction', () => {
    const registry = createGenerationJobRegistry();
    const job = registry.createChatReplyJob({ chatId: 'chat-0' });
    const timersBeforeFinish = countTimersKeepingProcessAlive();

    registry.fail(job.id, new Error('boom'));

    expect(registry.get(job.id)?.status).toBe('failed');
    expect(countTimersKeepingProcessAlive()).toBe(timersBeforeFinish);

    const referencedTimer = setTimeout(() => undefined, 60_000);
    expect(countTimersKeepingProcessAlive()).toBe(timersBeforeFinish + 1);
    clearTimeout(referencedTimer);
  });

  it('evicts failed jobs after the configured TTL', async () => {
    const registry = createGenerationJobRegistry({ finishedJobTtlMs: 20 });
    const job = registry.createChatReplyJob({ chatId: 'chat-1' });

    registry.fail(job.id, new Error('boom'));
    expect(registry.get(job.id)?.status).toBe('failed');

    await wait(60);

    expect(registry.get(job.id)).toBeNull();
    expect(registry.list()).toHaveLength(0);
  });

  it('evicts canceled jobs after the configured TTL', async () => {
    const registry = createGenerationJobRegistry({ finishedJobTtlMs: 20 });
    const job = registry.createChatReplyJob({ chatId: 'chat-2' });

    registry.cancel(job.id);
    expect(registry.get(job.id)?.status).toBe('canceled');

    await wait(60);

    expect(registry.get(job.id)).toBeNull();
  });

  it('keeps active jobs alive', async () => {
    const registry = createGenerationJobRegistry({ finishedJobTtlMs: 20 });
    const job = registry.createChatReplyJob({ chatId: 'chat-3' });

    await wait(60);

    expect(registry.get(job.id)?.status).toBe('queued');
  });
});

describe('InMemoryGenerationJobRegistry activity', () => {
  it('reports an active job while one is queued, and none once every job has settled', () => {
    const registry = createGenerationJobRegistry();

    expect(registry.hasActiveJob()).toBe(false);

    const first = registry.createChatReplyJob({ chatId: 'chat-a' });
    const second = registry.createChatReplyJob({ chatId: 'chat-b' });

    expect(registry.hasActiveJob()).toBe(true);

    registry.fail(first.id, new Error('boom'));

    expect(registry.hasActiveJob()).toBe(true);

    registry.cancel(second.id);

    expect(registry.hasActiveJob()).toBe(false);
  });
});

describe('InMemoryGenerationJobRegistry failures', () => {
  it('reports a chat save that Windows kept locked as the platform storage_file_busy problem, without its paths', () => {
    const registry = createGenerationJobRegistry();
    const job = registry.createChatReplyJob({ chatId: 'chat-locked' });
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

  it.each<[string, unknown]>([
    ['an error with an empty message', new Error('')],
    ['an error no module maps', new Error('ENOSPC: D:/Данные/chats')],
    ['a thrown string', 'сбой'],
    ['a thrown null', null],
    ['a rejection without a reason', undefined],
  ])('fails the job with the fallback problem for %s, and logs it once at error', async (_name, error) => {
    const { events, job, lines } = await failRunWith(error);

    expect(job).toMatchObject({ error: UNEXPECTED_FAILURE, status: 'failed' });
    expect(events.at(-1)).toEqual({ job, type: 'generation.job.updated' });
    expect(lines).toEqual([
      expect.objectContaining({
        chatId: 'lighthouse',
        code: 'generation_failed',
        jobId: job.id,
        level: 'error',
        msg: 'Generation job failed',
      }),
    ]);
  });

  it('logs the text of an unexpected error, which the chat only points to', async () => {
    const { lines } = await failRunWith(new Error('ENOSPC: D:/Данные/chats'));

    expect(lines).toEqual([
      expect.objectContaining({ err: expect.objectContaining({ message: 'ENOSPC: D:/Данные/chats' }) }),
    ]);
  });

  it('logs a refusal at warn with its code', async () => {
    const { job, lines } = await failRunWith(new ChatNotFoundError('lighthouse'));

    expect(job.error).toEqual({ code: 'chat_not_found', message: 'Чат не найден.' });
    expect(lines).toEqual([
      expect.objectContaining({ chatId: 'lighthouse', code: 'chat_not_found', jobId: job.id, level: 'warn' }),
    ]);
  });

  it('keeps a provider explanation of any length for the reader and out of the log', async () => {
    const explanation = `Маяк ${'о'.repeat(200_000)}`;
    const { job, lines } = await failRunWith(
      new ProviderGenerationError('Provider returned HTTP 500', { explanation }),
    );

    expect(GenerationJobDtoSchema.parse(job).error).toEqual({
      code: 'provider_generation_failed',
      message: explanation,
    });
    expect(lines).toEqual([
      expect.objectContaining({
        code: 'provider_generation_failed',
        err: expect.objectContaining({ message: 'Provider returned HTTP 500' }),
        level: 'error',
      }),
    ]);
    expect(JSON.stringify(lines)).not.toContain('Маяк');
  });

  it('fails the job with the fallback problem when describing its failure throws, and logs both faults', async () => {
    const { job, lines } = await failRunWith(new Error('Диск переполнен.'), {
      describeFailure: () => {
        throw new Error('Таблица сломана.');
      },
    });

    expect(job).toMatchObject({ error: UNEXPECTED_FAILURE, status: 'failed' });
    expect(lines.map(({ err, msg }) => ({ err, msg }))).toEqual([
      {
        err: expect.objectContaining({ message: 'Таблица сломана.' }),
        msg: 'Could not describe a failed generation job',
      },
      { err: expect.objectContaining({ message: 'Диск переполнен.' }), msg: 'Generation job failed' },
    ]);
  });

  it('settles the job and tells its subscribers when the log itself fails', async () => {
    const emitWarning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    onTestFinished(() => emitWarning.mockRestore());
    const refuse = () => {
      throw new Error('Лог закрыт.');
    };

    const { events, job } = await failRunWith(new Error('Диск переполнен.'), {
      logger: { error: refuse, warn: refuse },
    });

    expect(job).toMatchObject({ error: UNEXPECTED_FAILURE, status: 'failed' });
    expect(events.at(-1)).toEqual({ job, type: 'generation.job.updated' });
    expect(emitWarning).toHaveBeenCalledWith('The API log refused a line: Generation job failed');
  });

  it('describes a job failed from outside as a failed run is, and leaves the log line to the caller', () => {
    const { lines, logger } = createCapturingLogger();
    const registry = createGenerationJobRegistry({ logger });
    const missing = registry.createChatReplyJob({ chatId: 'чат-удалён' });
    const unexpected = registry.createChatReplyJob({ chatId: 'чат-сбой' });

    expect(registry.fail(missing.id, new ChatNotFoundError('чат-удалён'))?.error).toEqual({
      code: 'chat_not_found',
      message: 'Чат не найден.',
    });
    expect(registry.fail(unexpected.id, new Error(''))?.error).toEqual(UNEXPECTED_FAILURE);
    expect(lines).toEqual([]);
  });

  it('logs nothing for a canceled job, whatever its runner fails with afterwards', async () => {
    const { lines, logger } = createCapturingLogger();
    const registry = createGenerationJobRegistry({ logger });
    const aborted = registry.createChatReplyJob({ chatId: 'чат-отмена' });
    const broken = registry.createChatReplyJob({ chatId: 'чат-отмена-и-сбой' });
    registry.runChatReplyJob(aborted.id, ({ signal }) => {
      registry.cancel(aborted.id);

      return Promise.reject(signal.reason);
    });
    registry.runChatReplyJob(broken.id, () => {
      registry.cancel(broken.id);

      return Promise.reject(new Error('Соединение закрыто.'));
    });
    await setImmediate();

    expect(registry.list().map(({ error, status }) => ({ error, status }))).toEqual([
      { error: null, status: 'canceled' },
      { error: null, status: 'canceled' },
    ]);
    expect(lines).toEqual([]);
  });
});

describe('InMemoryGenerationJobRegistry subscribers', () => {
  it('drops and logs a subscriber that throws, while the others still receive the terminal event', async () => {
    const { lines, logger } = createCapturingLogger();
    const registry = createGenerationJobRegistry({ logger });
    const session = new InMemoryChatSessions().create('чат-поток', '2026-03-01T09:00:00.000Z');
    const { id } = registry.createChatReplyJob({ chatId: 'чат-поток' });
    const broken = vi.fn(() => {
      throw new Error('Поток закрыт.');
    });
    const events: GenerationJobEvent[] = [];
    registry.subscribe(id, broken);
    registry.subscribe(id, (event) => events.push(event));
    const settled = waitForSettledGenerationJob(registry, id);

    registry.runChatReplyJob(id, async ({ publishDelta }) => {
      publishDelta('Маяк', 'reply');

      return session;
    });

    expect(await settled).toMatchObject({ error: null, status: 'completed' });
    expect(events.map(({ job, type }) => [type, job.status])).toEqual([
      ['generation.job.updated', 'running'],
      ['chat.reply.delta', 'running'],
      ['chat.session.updated', 'completed'],
      ['generation.job.updated', 'completed'],
    ]);
    expect(broken).toHaveBeenCalledTimes(1);
    expect(lines).toEqual([
      expect.objectContaining({
        chatId: 'чат-поток',
        err: expect.objectContaining({ message: 'Поток закрыт.' }),
        jobId: id,
        level: 'warn',
      }),
    ]);
  });

  it('a second unsubscribe of an old subscriber leaves a newer one in place', () => {
    const registry = createGenerationJobRegistry();
    const { id } = registry.createChatReplyJob({ chatId: 'чат-подписка' });
    const unsubscribe = registry.subscribe(id, () => undefined);
    unsubscribe();
    const events: GenerationJobEvent[] = [];
    registry.subscribe(id, (event) => events.push(event));

    unsubscribe();
    registry.cancel(id);

    expect(events).toHaveLength(1);
  });
});

describe('InMemoryGenerationJobRegistry deltas', () => {
  it('stops relaying deltas once the job is canceled, so subscribers end on the canceled status', async () => {
    const registry = createGenerationJobRegistry();
    const job = registry.createChatReplyJob({ chatId: 'chat-4' });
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
    await setImmediate();

    expect(events.flatMap((event) => (event.type === 'chat.reply.delta' ? [event.delta] : []))).toEqual(['Пер']);
    expect(events.at(-1)).toMatchObject({ job: { status: 'canceled' }, type: 'generation.job.updated' });
  });
});

describe('InMemoryGenerationJobRegistry clock', () => {
  it('stamps createdAt, startedAt and completedAt from the injected clock', async () => {
    const clock = createManualClock({ start: new Date('2026-03-01T10:00:00.000Z'), stepMs: 0 });
    const registry = createGenerationJobRegistry({ clock });
    const session = new InMemoryChatSessions().create('chat-5', '2026-03-01T09:00:00.000Z');
    const job = registry.createChatReplyJob({ chatId: 'chat-5' });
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
    const registry = createGenerationJobRegistry();
    const session = new InMemoryChatSessions().create('чат-сохранение', '2026-03-01T09:00:00.000Z');
    const job = registry.createChatReplyJob({ chatId: 'чат-сохранение' });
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
    const registry = createGenerationJobRegistry();
    const session = new InMemoryChatSessions().create('чат-после-записи', '2026-03-01T09:00:00.000Z');
    const job = registry.createChatReplyJob({ chatId: 'чат-после-записи' });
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
    const registry = createGenerationJobRegistry();
    const session = new InMemoryChatSessions().create('чат-отмена', '2026-03-01T09:00:00.000Z');
    const job = registry.createChatReplyJob({ chatId: 'чат-отмена' });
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
    await setImmediate();

    expect(error).toBeInstanceOf(DOMException);
    expect((error as DOMException).name).toBe('AbortError');
    expect(persist).not.toHaveBeenCalled();
    expect(registry.get(job.id)).toMatchObject({ error: null, status: 'canceled' });
    expect(events.some((event) => event.type === 'chat.session.updated')).toBe(false);
    expect(events.at(-1)).toMatchObject({ job: { status: 'canceled' }, type: 'generation.job.updated' });
  });

  it('reports a write that fails after a mid-commit cancel as failed, not canceled', async () => {
    const registry = createGenerationJobRegistry();
    const job = registry.createChatReplyJob({ chatId: 'чат-сбой' });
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
      error: UNEXPECTED_FAILURE,
      status: 'failed',
    });
    expect(events.some((event) => event.job.status === 'canceled')).toBe(false);
  });

  it('lets a reply being persisted finish when the registry closes mid-commit', async () => {
    const registry = createGenerationJobRegistry();
    const session = new InMemoryChatSessions().create('чат-закрытие', '2026-03-01T09:00:00.000Z');
    const job = registry.createChatReplyJob({ chatId: 'чат-закрытие' });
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
    const registry = createGenerationJobRegistry();
    const finished = registry.createChatReplyJob({ chatId: 'chat-6' });
    registry.fail(finished.id, new Error('boom'));
    const active = registry.createChatReplyJob({ chatId: 'chat-7' });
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
