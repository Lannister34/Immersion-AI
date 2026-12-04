import type { WorldNotesUpdateState, WorldNotesUpdateStatusDto } from '@immersion/contracts/generation';

import type { Clock } from '../../../platform/clock/clock.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import type { ForegroundCompletionListener } from '../application/foreground-completion-listener.js';
import type {
  WorldNotesFailureClassifier,
  WorldNotesScheduleOptions,
  WorldNotesUpdateOutcome,
  WorldNotesUpdateRun,
  WorldNotesUpdater,
  WorldNotesUpdateStatusFeed,
  WorldNotesUpdateStatusListener,
} from '../application/world-notes-updater.js';
import type { UpdaterTimers } from './updater-timers.js';

export interface WorldNotesUpdateTiming {
  readonly resumeDelayMs: number;
  readonly silenceTimeoutMs: number;
}

export interface InMemoryWorldNotesUpdaterOptions {
  readonly classifyFailure: WorldNotesFailureClassifier;
  readonly clock: Clock;
  readonly logger: LogPort;
  readonly maxStatuses?: number;
  readonly runUpdate: WorldNotesUpdateRun;
  readonly timers: UpdaterTimers;
  readonly timing: WorldNotesUpdateTiming;
}

interface RunningUpdate {
  readonly chatId: string;
  readonly controller: AbortController;
}

const DEFAULT_MAX_STATUSES = 200;
const PREEMPTED = 'world-notes-update-preempted';
const TIMED_OUT = 'world-notes-update-timed-out';
const CLOSED = 'world-notes-updater-closed';
const TIMED_OUT_MESSAGE = 'Модель слишком долго молчала, заметки не обновлены.';
const UNEXPECTED_FAILURE_MESSAGE = 'Не удалось обновить заметки из-за внутренней ошибки; подробности в логе сервера.';

function idleStatus(chatId: string): WorldNotesUpdateStatusDto {
  return { chatId, error: null, finishedAt: null, state: 'idle' };
}

export class InMemoryWorldNotesUpdater
  implements WorldNotesUpdater, WorldNotesUpdateStatusFeed, ForegroundCompletionListener
{
  private readonly queue: string[] = [];
  private readonly forced = new Set<string>();
  private readonly statuses = new Map<string, WorldNotesUpdateStatusDto>();
  private readonly listeners = new Set<WorldNotesUpdateStatusListener>();
  private readonly maxStatuses: number;
  private running: RunningUpdate | null = null;
  private foregroundBusy = false;
  private resumeHandle: unknown = null;
  private closed = false;

  constructor(private readonly options: InMemoryWorldNotesUpdaterOptions) {
    this.maxStatuses = options.maxStatuses ?? DEFAULT_MAX_STATUSES;
  }

  scheduleUpdate(chatId: string, options: WorldNotesScheduleOptions = {}): void {
    if (this.closed) return;
    if (options.force) this.forced.add(chatId);
    if (!this.queue.includes(chatId)) this.queue.push(chatId);
    if (this.running?.chatId !== chatId) this.setState(chatId, 'queued', null);
    this.pump();
  }

  getStatus(chatId: string): WorldNotesUpdateStatusDto {
    return this.statuses.get(chatId) ?? idleStatus(chatId);
  }

  subscribe(listener: WorldNotesUpdateStatusListener): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  foregroundStarted(): void {
    this.foregroundBusy = true;
    this.cancelResume();
    this.running?.controller.abort(PREEMPTED);
  }

  foregroundEnded(): void {
    this.foregroundBusy = false;
    this.cancelResume();
    this.resumeHandle = this.options.timers.setTimeout(() => {
      this.resumeHandle = null;
      this.pump();
    }, this.options.timing.resumeDelayMs);
  }

  close(): void {
    this.closed = true;
    this.cancelResume();
    this.queue.length = 0;
    this.forced.clear();
    this.running?.controller.abort(CLOSED);
  }

  private cancelResume(): void {
    if (this.resumeHandle !== null) {
      this.options.timers.clearTimeout(this.resumeHandle);
      this.resumeHandle = null;
    }
  }

  private pump(): void {
    if (this.closed || this.foregroundBusy || this.resumeHandle !== null || this.running !== null) return;
    const chatId = this.queue.shift();
    if (chatId === undefined) return;
    void this.run(chatId);
  }

  private async run(chatId: string): Promise<void> {
    const { timers, timing } = this.options;
    const force = this.forced.delete(chatId);
    const controller = new AbortController();
    this.running = { chatId, controller };
    this.setState(chatId, 'running', null);
    const armSilenceTimer = (): unknown =>
      timers.setTimeout(() => controller.abort(TIMED_OUT), timing.silenceTimeoutMs);
    let silenceTimer = armSilenceTimer();
    const onProgress = (): void => {
      if (controller.signal.aborted) return;
      timers.clearTimeout(silenceTimer);
      silenceTimer = armSilenceTimer();
    };

    try {
      const outcome = await this.options.runUpdate(chatId, { force, onProgress, signal: controller.signal });
      this.finish(chatId, outcome, force);
    } catch (error) {
      this.fail(chatId, controller.signal, error, force);
    } finally {
      timers.clearTimeout(silenceTimer);
      this.running = null;
      this.pump();
    }
  }

  private finish(chatId: string, outcome: WorldNotesUpdateOutcome, force: boolean): void {
    if (outcome === 'missing') {
      this.statuses.delete(chatId);
      this.publish(idleStatus(chatId));
      return;
    }
    if (outcome === 'retry') {
      this.requeue(chatId, force);
      return;
    }
    this.settle(chatId, 'idle', null);
  }

  private fail(chatId: string, signal: AbortSignal, error: unknown, force: boolean): void {
    if (signal.reason === CLOSED) return;
    if (signal.reason === PREEMPTED) {
      this.requeue(chatId, force);
      return;
    }
    if (signal.reason === TIMED_OUT) {
      this.options.logger.warn({ chatId, err: error }, 'World notes update timed out.');
      this.settle(chatId, 'failed', TIMED_OUT_MESSAGE);
      return;
    }
    const message = this.options.classifyFailure(error);
    if (message === null) {
      this.options.logger.error({ chatId, err: error }, 'World notes update failed unexpectedly.');
    } else {
      this.options.logger.warn({ chatId, err: error }, 'World notes update failed.');
    }
    this.settle(chatId, 'failed', message ?? UNEXPECTED_FAILURE_MESSAGE);
  }

  private settle(chatId: string, state: 'failed' | 'idle', error: string | null): void {
    if (this.queue.includes(chatId)) {
      this.setState(chatId, 'queued', null);
      return;
    }
    this.setState(chatId, state, error);
  }

  private requeue(chatId: string, force: boolean): void {
    if (force) this.forced.add(chatId);
    if (!this.queue.includes(chatId)) this.queue.unshift(chatId);
    this.setState(chatId, 'queued', null);
  }

  private setState(chatId: string, state: WorldNotesUpdateState, error: string | null): void {
    const finishedAt = state === 'idle' || state === 'failed' ? this.options.clock.now().toISOString() : null;
    const status: WorldNotesUpdateStatusDto = { chatId, error, finishedAt, state };
    this.statuses.delete(chatId);
    this.statuses.set(chatId, status);
    this.trimStatuses();
    this.publish(status);
  }

  private publish(status: WorldNotesUpdateStatusDto): void {
    for (const listener of this.listeners) listener(status);
  }

  private trimStatuses(): void {
    for (const [chatId, status] of this.statuses) {
      if (this.statuses.size <= this.maxStatuses) return;
      if (status.state === 'idle' || status.state === 'failed') this.statuses.delete(chatId);
    }
  }
}
