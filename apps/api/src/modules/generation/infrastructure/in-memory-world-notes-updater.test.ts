import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createManualClock } from '../../../test-support/manual-clock.js';
import type { WorldNotesUpdateOutcome, WorldNotesUpdateRequest } from '../application/world-notes-updater.js';
import { InMemoryWorldNotesUpdater } from './in-memory-world-notes-updater.js';
import { systemUpdaterTimers } from './updater-timers.js';

const TIMING = { resumeDelayMs: 1_500, silenceTimeoutMs: 60_000 };
const KNOWN_FAILURE = 'Провайдер недоступен.';

class KnownFailure extends Error {}

interface RunResult {
  readonly promise: Promise<WorldNotesUpdateOutcome>;
  resolve(outcome: WorldNotesUpdateOutcome): void;
  reject(error: Error): void;
}

interface StartedRun {
  readonly chatId: string;
  readonly request: WorldNotesUpdateRequest;
  readonly result: RunResult;
}

function createRunResult(): RunResult {
  let resolve: (outcome: WorldNotesUpdateOutcome) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<WorldNotesUpdateOutcome>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });

  return { promise, reject, resolve };
}

describe('InMemoryWorldNotesUpdater', () => {
  let runs: StartedRun[];
  let logs: ReturnType<typeof createCapturingLogger>;

  beforeEach(() => {
    vi.useFakeTimers();
    runs = [];
    logs = createCapturingLogger();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function createUpdater(maxStatuses?: number): InMemoryWorldNotesUpdater {
    return new InMemoryWorldNotesUpdater({
      classifyFailure: (error) => (error instanceof KnownFailure ? error.message : null),
      clock: createManualClock(),
      logger: logs.logger,
      ...(maxStatuses === undefined ? {} : { maxStatuses }),
      runUpdate: (chatId, request) => {
        const result = createRunResult();
        request.signal.addEventListener('abort', () => result.reject(new Error('aborted')), { once: true });
        runs.push({ chatId, request, result });

        return result.promise;
      },
      timers: systemUpdaterTimers,
      timing: TIMING,
    });
  }

  function lastRun(): StartedRun {
    const run = runs.at(-1);
    if (run === undefined) throw new Error('No update has started.');
    return run;
  }

  async function settle(run: StartedRun, outcome: WorldNotesUpdateOutcome): Promise<void> {
    run.result.resolve(outcome);
    await vi.advanceTimersByTimeAsync(0);
  }

  it('starts a scheduled update at once when nothing else runs, and reports it finished', async () => {
    const updater = createUpdater();

    updater.scheduleUpdate('chat-a');

    expect(runs.map((run) => run.chatId)).toEqual(['chat-a']);
    expect(lastRun().request.force).toBe(false);
    expect(updater.getStatus('chat-a').state).toBe('running');
    await settle(lastRun(), 'done');
    expect(updater.getStatus('chat-a')).toMatchObject({ error: null, state: 'idle' });
    expect(updater.getStatus('chat-a').finishedAt).not.toBeNull();
  });

  it('reports a chat it has never updated as idle', () => {
    expect(createUpdater().getStatus('chat-x')).toEqual({
      chatId: 'chat-x',
      error: null,
      finishedAt: null,
      state: 'idle',
    });
  });

  it('runs one update at a time, in the order chats were scheduled, without queueing a chat twice', async () => {
    const updater = createUpdater();

    updater.scheduleUpdate('chat-a');
    updater.scheduleUpdate('chat-b');
    updater.scheduleUpdate('chat-b');
    updater.scheduleUpdate('chat-c');

    expect(runs).toHaveLength(1);
    expect(updater.getStatus('chat-b').state).toBe('queued');
    await settle(lastRun(), 'done');
    await settle(lastRun(), 'done');
    await settle(lastRun(), 'done');
    expect(runs.map((run) => run.chatId)).toEqual(['chat-a', 'chat-b', 'chat-c']);
  });

  it('keeps a chat reported as queued when it was scheduled again while its update ran', async () => {
    const updater = createUpdater();

    updater.scheduleUpdate('chat-a');
    const firstRun = lastRun();
    updater.scheduleUpdate('chat-b');
    updater.scheduleUpdate('chat-a');
    await settle(firstRun, 'done');

    expect(lastRun().chatId).toBe('chat-b');
    expect(updater.getStatus('chat-a')).toMatchObject({ error: null, finishedAt: null, state: 'queued' });
    lastRun().result.reject(new KnownFailure(KNOWN_FAILURE));
    await vi.advanceTimersByTimeAsync(0);
    expect(updater.getStatus('chat-b')).toMatchObject({ error: KNOWN_FAILURE, state: 'failed' });
    expect(lastRun().chatId).toBe('chat-a');
    expect(updater.getStatus('chat-a').state).toBe('running');
  });

  it('waits while a user reply is generating and starts only after the resume delay', async () => {
    const updater = createUpdater();

    updater.foregroundStarted();
    updater.scheduleUpdate('chat-a');
    expect(runs).toHaveLength(0);
    updater.foregroundEnded();
    await vi.advanceTimersByTimeAsync(TIMING.resumeDelayMs - 1);
    expect(runs).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);

    expect(runs.map((run) => run.chatId)).toEqual(['chat-a']);
  });

  it('gives way to a user reply: aborts the running update, queues it first and runs it again afterwards', async () => {
    const updater = createUpdater();
    updater.scheduleUpdate('chat-a', { force: true });
    updater.scheduleUpdate('chat-b');
    const first = lastRun();

    updater.foregroundStarted();
    await vi.advanceTimersByTimeAsync(0);

    expect(first.request.signal.aborted).toBe(true);
    expect(updater.getStatus('chat-a')).toMatchObject({ error: null, state: 'queued' });
    expect(runs).toHaveLength(1);
    updater.foregroundEnded();
    await vi.advanceTimersByTimeAsync(TIMING.resumeDelayMs);
    expect(runs.map((run) => run.chatId)).toEqual(['chat-a', 'chat-a']);
    expect(lastRun().request.force).toBe(true);
    expect(logs.lines.filter((line) => line.level === 'warn')).toEqual([]);
  });

  it('holds back again when another user reply starts during the resume delay', async () => {
    const updater = createUpdater();
    updater.foregroundStarted();
    updater.scheduleUpdate('chat-a');
    updater.foregroundEnded();
    await vi.advanceTimersByTimeAsync(TIMING.resumeDelayMs - 1);

    updater.foregroundStarted();
    await vi.advanceTimersByTimeAsync(TIMING.resumeDelayMs);

    expect(runs).toHaveLength(0);
  });

  it('keeps an update alive while the model keeps writing, however long it takes', async () => {
    const updater = createUpdater();
    updater.scheduleUpdate('chat-a');

    for (let step = 0; step < 5; step += 1) {
      await vi.advanceTimersByTimeAsync(TIMING.silenceTimeoutMs - 1);
      lastRun().request.onProgress();
    }

    expect(lastRun().request.signal.aborted).toBe(false);
    expect(updater.getStatus('chat-a').state).toBe('running');
  });

  it('marks an update whose model stays silent past the timeout as failed and moves on to the next chat', async () => {
    const updater = createUpdater();
    updater.scheduleUpdate('chat-a');
    updater.scheduleUpdate('chat-b');
    lastRun().request.onProgress();

    await vi.advanceTimersByTimeAsync(TIMING.silenceTimeoutMs);

    expect(runs[0]?.request.signal.aborted).toBe(true);
    expect(updater.getStatus('chat-a')).toMatchObject({
      error: 'Модель слишком долго молчала, заметки не обновлены.',
      state: 'failed',
    });
    expect(runs.map((run) => run.chatId)).toEqual(['chat-a', 'chat-b']);
    expect(logs.lines.some((line) => line.level === 'warn' && line.chatId === 'chat-a')).toBe(true);
  });

  it('keeps the error of a failed update until the chat is scheduled again', async () => {
    const updater = createUpdater();
    updater.scheduleUpdate('chat-a');

    lastRun().result.reject(new KnownFailure(KNOWN_FAILURE));
    await vi.advanceTimersByTimeAsync(0);

    expect(updater.getStatus('chat-a')).toMatchObject({ error: KNOWN_FAILURE, state: 'failed' });
    updater.scheduleUpdate('chat-a');
    expect(updater.getStatus('chat-a')).toMatchObject({ error: null, state: 'running' });
  });

  it('never shows the message of an unexpected error, and logs it as an error', async () => {
    const updater = createUpdater();
    updater.scheduleUpdate('chat-a');

    lastRun().result.reject(new Error("EPERM: operation not permitted, rename 'D:\\data\\chats\\a.jsonl'"));
    await vi.advanceTimersByTimeAsync(0);

    expect(updater.getStatus('chat-a')).toMatchObject({
      error: 'Не удалось обновить заметки из-за внутренней ошибки; подробности в логе сервера.',
      state: 'failed',
    });
    expect(logs.lines.some((line) => line.level === 'error' && line.chatId === 'chat-a')).toBe(true);
  });

  it('runs a chat again right away when its notes or transcript changed under the update', async () => {
    const updater = createUpdater();
    updater.scheduleUpdate('chat-a', { force: true });
    updater.scheduleUpdate('chat-b');

    await settle(lastRun(), 'retry');

    expect(runs.map((run) => run.chatId)).toEqual(['chat-a', 'chat-a']);
    expect(lastRun().request.force).toBe(true);
    expect(updater.getStatus('chat-a').state).toBe('running');
  });

  it('forgets a chat that was deleted while it waited', async () => {
    const updater = createUpdater();
    updater.scheduleUpdate('chat-a');

    await settle(lastRun(), 'missing');

    expect(updater.getStatus('chat-a').finishedAt).toBeNull();
  });

  it('tells its listeners every status change, a retry as queued and a deleted chat as idle', async () => {
    const updater = createUpdater();
    const heard: string[] = [];
    const unsubscribe = updater.subscribe((status) => heard.push(`${status.chatId} ${status.state}`));

    updater.scheduleUpdate('chat-a');
    await settle(lastRun(), 'retry');
    await settle(lastRun(), 'missing');
    unsubscribe();
    updater.scheduleUpdate('chat-b');

    expect(heard).toEqual(['chat-a queued', 'chat-a running', 'chat-a queued', 'chat-a running', 'chat-a idle']);
    expect(updater.getStatus('chat-a').finishedAt).toBeNull();
  });

  it('keeps only the newest finished statuses past its limit', async () => {
    const updater = createUpdater(2);

    for (const chatId of ['chat-a', 'chat-b', 'chat-c']) {
      updater.scheduleUpdate(chatId);
      await settle(lastRun(), 'done');
    }

    expect(updater.getStatus('chat-a').finishedAt).toBeNull();
    expect(updater.getStatus('chat-b').finishedAt).not.toBeNull();
    expect(updater.getStatus('chat-c').finishedAt).not.toBeNull();
  });

  it('aborts the running update on close, without a failure, and ignores later schedules', async () => {
    const updater = createUpdater();
    updater.scheduleUpdate('chat-a');
    updater.scheduleUpdate('chat-b');
    const first = lastRun();

    updater.close();
    await vi.advanceTimersByTimeAsync(TIMING.silenceTimeoutMs);
    updater.scheduleUpdate('chat-c');

    expect(first.request.signal.aborted).toBe(true);
    expect(runs.map((run) => run.chatId)).toEqual(['chat-a']);
    expect(updater.getStatus('chat-a').state).not.toBe('failed');
    expect(logs.lines.filter((line) => line.level === 'warn')).toEqual([]);
  });
});
