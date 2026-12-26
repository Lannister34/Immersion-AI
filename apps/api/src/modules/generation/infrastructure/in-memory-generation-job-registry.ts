import { randomUUID } from 'node:crypto';
import type { ChatSessionDto } from '@immersion/contracts/chats';
import type {
  GenerationJobDto,
  GenerationJobEvent,
  GenerationJobId,
  GenerationJobStatus,
} from '@immersion/contracts/generation';

import { isAbortError } from '../../../platform/abort-error.js';
import type { Clock } from '../../../platform/clock/clock.js';
import { isServerFault, type Problem, problem } from '../../../platform/http/problem.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import {
  ActiveGenerationJobExistsError,
  type ChatReplyGenerationJobRunnerInput,
  type CreateChatReplyGenerationJobInput,
  type GenerationJobEventSubscriber,
  type GenerationJobRegistry,
} from '../application/generation-job-registry.js';

interface StoredGenerationJob {
  committing: boolean;
  controller: AbortController;
  dto: GenerationJobDto;
}

export interface InMemoryGenerationJobRegistryOptions {
  readonly clock: Clock;
  readonly describeFailure: (error: unknown) => Problem | null;
  readonly finishedJobTtlMs?: number;
  readonly logger: Pick<LogPort, 'error' | 'warn'>;
}

const DEFAULT_FINISHED_JOB_TTL_MS = 5 * 60 * 1000;
const UNEXPECTED_FAILURE = problem(500, 'generation_failed', 'Генерация не удалась — подробности в логе API.');

function isActiveStatus(status: GenerationJobStatus) {
  return status === 'queued' || status === 'running';
}

function cloneJob(job: GenerationJobDto): GenerationJobDto {
  return {
    ...job,
    error: job.error ? { ...job.error } : null,
  };
}

export class InMemoryGenerationJobRegistry implements GenerationJobRegistry {
  private readonly jobs = new Map<GenerationJobId, StoredGenerationJob>();
  private readonly subscribers = new Map<GenerationJobId, Set<GenerationJobEventSubscriber>>();
  private readonly evictionTimers = new Map<GenerationJobId, ReturnType<typeof setTimeout>>();
  private readonly clock: Clock;
  private readonly describeFailure: InMemoryGenerationJobRegistryOptions['describeFailure'];
  private readonly finishedJobTtlMs: number;
  private readonly logger: InMemoryGenerationJobRegistryOptions['logger'];

  constructor(options: InMemoryGenerationJobRegistryOptions) {
    this.clock = options.clock;
    this.describeFailure = options.describeFailure;
    this.finishedJobTtlMs = options.finishedJobTtlMs ?? DEFAULT_FINISHED_JOB_TTL_MS;
    this.logger = options.logger;
  }

  cancel(jobId: GenerationJobId): GenerationJobDto | null {
    const storedJob = this.jobs.get(jobId);

    if (!storedJob) {
      return null;
    }

    if (!isActiveStatus(storedJob.dto.status) || storedJob.committing) {
      return cloneJob(storedJob.dto);
    }

    storedJob.controller.abort();
    const canceledJob = this.updateJob(jobId, {
      completedAt: this.timestamp(),
      error: null,
      status: 'canceled',
    });

    this.emit({
      job: canceledJob,
      type: 'generation.job.updated',
    });

    return canceledJob;
  }

  close(): void {
    for (const [jobId, storedJob] of this.jobs) {
      if (isActiveStatus(storedJob.dto.status)) {
        this.cancel(jobId);
      }
    }

    for (const timer of this.evictionTimers.values()) {
      clearTimeout(timer);
    }

    this.evictionTimers.clear();
  }

  hasActiveJob(): boolean {
    for (const storedJob of this.jobs.values()) {
      if (isActiveStatus(storedJob.dto.status)) {
        return true;
      }
    }

    return false;
  }

  createChatReplyJob(input: CreateChatReplyGenerationJobInput): GenerationJobDto {
    const activeJob = this.findActiveChatReplyJob(input.chatId);

    if (activeJob) {
      throw new ActiveGenerationJobExistsError(input.chatId, activeJob);
    }

    const now = this.timestamp();
    const job: GenerationJobDto = {
      chatId: input.chatId,
      completedAt: null,
      createdAt: now,
      error: null,
      id: randomUUID(),
      kind: 'chat_reply',
      startedAt: null,
      status: 'queued',
      updatedAt: now,
    };

    this.jobs.set(job.id, {
      committing: false,
      controller: new AbortController(),
      dto: job,
    });

    return cloneJob(job);
  }

  fail(jobId: GenerationJobId, error: unknown): GenerationJobDto | null {
    const storedJob = this.jobs.get(jobId);

    if (!storedJob) {
      return null;
    }

    if (!isActiveStatus(storedJob.dto.status)) {
      return cloneJob(storedJob.dto);
    }

    const failedJob = this.failWith(storedJob.dto, this.problemOf(storedJob.dto, error));

    this.emit({
      job: failedJob,
      type: 'generation.job.updated',
    });

    return failedJob;
  }

  get(jobId: GenerationJobId): GenerationJobDto | null {
    const storedJob = this.jobs.get(jobId);

    return storedJob ? cloneJob(storedJob.dto) : null;
  }

  list(input: { chatId?: string } = {}): GenerationJobDto[] {
    return [...this.jobs.values()]
      .map((storedJob) => storedJob.dto)
      .filter((job) => !input.chatId || job.chatId === input.chatId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .map(cloneJob);
  }

  subscribe(jobId: GenerationJobId, subscriber: GenerationJobEventSubscriber): () => void {
    const subscribers = this.subscribers.get(jobId) ?? new Set<GenerationJobEventSubscriber>();

    subscribers.add(subscriber);
    this.subscribers.set(jobId, subscribers);

    return () => this.unsubscribe(jobId, subscriber);
  }

  runChatReplyJob(
    jobId: GenerationJobId,
    runner: (input: ChatReplyGenerationJobRunnerInput) => Promise<ChatSessionDto>,
  ): void {
    queueMicrotask(() => {
      this.executeChatReplyJob(jobId, runner).catch((error: unknown) => this.settleFailedRun(jobId, error));
    });
  }

  private unsubscribe(jobId: GenerationJobId, subscriber: GenerationJobEventSubscriber) {
    const subscribers = this.subscribers.get(jobId);

    subscribers?.delete(subscriber);

    if (subscribers?.size === 0) {
      this.subscribers.delete(jobId);
    }
  }

  private problemOf(job: GenerationJobDto, error: unknown): Problem {
    try {
      return this.describeFailure(error) ?? UNEXPECTED_FAILURE;
    } catch (describingError) {
      this.log(
        'error',
        { chatId: job.chatId, err: describingError, jobId: job.id },
        'Could not describe a failed generation job',
      );

      return UNEXPECTED_FAILURE;
    }
  }

  private failWith(job: GenerationJobDto, { body: { code, message } }: Problem): GenerationJobDto {
    return this.updateJob(job.id, {
      completedAt: this.timestamp(),
      error: { code, message },
      status: 'failed',
    });
  }

  private log(level: 'error' | 'warn', fields: object, message: string) {
    try {
      this.logger[level](fields, message);
    } catch {
      process.emitWarning(`The API log refused a line: ${message}`);
    }
  }

  private timestamp(): string {
    return this.clock.now().toISOString();
  }

  private scheduleEviction(jobId: GenerationJobId) {
    const existingTimer = this.evictionTimers.get(jobId);

    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      this.evictionTimers.delete(jobId);
      this.jobs.delete(jobId);
      this.subscribers.delete(jobId);
    }, this.finishedJobTtlMs);

    timer.unref?.();
    this.evictionTimers.set(jobId, timer);
  }

  private emit(event: GenerationJobEvent) {
    const subscribers = this.subscribers.get(event.job.id);

    if (!subscribers) {
      return;
    }

    for (const subscriber of [...subscribers]) {
      try {
        subscriber(event);
      } catch (error) {
        this.unsubscribe(event.job.id, subscriber);
        this.log(
          'warn',
          { chatId: event.job.chatId, err: error, jobId: event.job.id },
          'A generation job subscriber failed and gets no more events',
        );
      }
    }
  }

  private findActiveChatReplyJob(chatId: string) {
    const activeJob = [...this.jobs.values()]
      .map((storedJob) => storedJob.dto)
      .find((job) => job.chatId === chatId && job.kind === 'chat_reply' && isActiveStatus(job.status));

    return activeJob ? cloneJob(activeJob) : null;
  }

  private async executeChatReplyJob(
    jobId: GenerationJobId,
    runner: (input: ChatReplyGenerationJobRunnerInput) => Promise<ChatSessionDto>,
  ) {
    const storedJob = this.jobs.get(jobId);

    if (!storedJob || !isActiveStatus(storedJob.dto.status)) {
      return;
    }

    const runningJob = this.updateJob(jobId, {
      startedAt: this.timestamp(),
      status: 'running',
    });

    this.emit({
      job: runningJob,
      type: 'generation.job.updated',
    });

    const session = await runner({
      commit: (persist) => {
        if (storedJob.controller.signal.aborted) {
          return Promise.reject(new DOMException('Generation was canceled.', 'AbortError'));
        }

        storedJob.committing = true;

        return persist();
      },
      jobId,
      publishDelta: (delta, channel) => {
        const job = this.jobs.get(jobId);

        if (delta.length > 0 && job && isActiveStatus(job.dto.status)) {
          this.emit({ channel, delta, job: cloneJob(job.dto), type: 'chat.reply.delta' });
        }
      },
      signal: storedJob.controller.signal,
    });

    if (!isActiveStatus(storedJob.dto.status)) {
      return;
    }

    const completedJob = this.updateJob(jobId, {
      completedAt: this.timestamp(),
      error: null,
      status: 'completed',
    });

    this.emit({
      job: completedJob,
      session,
      type: 'chat.session.updated',
    });
    this.emit({
      job: completedJob,
      type: 'generation.job.updated',
    });
  }

  private settleFailedRun(jobId: GenerationJobId, error: unknown) {
    const storedJob = this.jobs.get(jobId);

    if (!storedJob || !isActiveStatus(storedJob.dto.status)) {
      return;
    }

    if (isAbortError(error)) {
      this.emit({
        job: this.updateJob(jobId, { completedAt: this.timestamp(), error: null, status: 'canceled' }),
        type: 'generation.job.updated',
      });

      return;
    }

    const failure = this.problemOf(storedJob.dto, error);
    const failedJob = this.failWith(storedJob.dto, failure);

    this.log(
      isServerFault(failure) ? 'error' : 'warn',
      { chatId: failedJob.chatId, code: failure.body.code, err: error, jobId },
      'Generation job failed',
    );
    this.emit({ job: failedJob, type: 'generation.job.updated' });
  }

  private updateJob(
    jobId: GenerationJobId,
    patch: Pick<GenerationJobDto, 'status'> & Partial<Omit<GenerationJobDto, 'id' | 'kind' | 'chatId' | 'createdAt'>>,
  ) {
    const storedJob = this.jobs.get(jobId);

    if (!storedJob) {
      throw new Error(`Generation job not found: ${jobId}`);
    }

    const updatedJob: GenerationJobDto = {
      ...storedJob.dto,
      ...patch,
      updatedAt: this.timestamp(),
    };

    storedJob.dto = updatedJob;

    if (!isActiveStatus(updatedJob.status)) {
      this.scheduleEviction(jobId);
    }

    return cloneJob(updatedJob);
  }
}
