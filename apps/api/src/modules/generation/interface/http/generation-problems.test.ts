import type { GenerationJobDto } from '@immersion/contracts/generation';
import { describe, expect, it } from 'vitest';
import {
  ChatChangedDuringGenerationError,
  ChatNotEmptyError,
  ChatTranscriptEmptyError,
  GenerationJobNotFoundError,
  NoAssistantMessageToRegenerateError,
  NothingToAnswerError,
  NothingToContinueError,
  ProviderGenerationError,
  ProviderReplyTruncatedError,
} from '../../application/generation-errors.js';
import { ActiveGenerationJobExistsError } from '../../application/generation-job-registry.js';
import { generationProblems } from './generation-problems.js';

const CHAT_ID = 'ceramics-chat';

const ACTIVE_JOB: GenerationJobDto = {
  chatId: CHAT_ID,
  completedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  error: null,
  id: '6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60',
  kind: 'chat_reply',
  startedAt: '2026-01-01T00:00:01.000Z',
  status: 'running',
  updatedAt: '2026-01-01T00:00:01.000Z',
};

describe('generationProblems', () => {
  it('answers each transcript refusal with 409 and its own code and text', () => {
    expect(generationProblems.map(new NoAssistantMessageToRegenerateError(CHAT_ID))).toEqual({
      statusCode: 409,
      body: {
        code: 'no_assistant_message_to_regenerate',
        message: 'Перегенерировать нечего: чат не заканчивается ответом персонажа на сообщение пользователя.',
      },
    });
    expect(generationProblems.map(new NothingToAnswerError(CHAT_ID))).toEqual({
      statusCode: 409,
      body: {
        code: 'nothing_to_answer',
        message: 'Отвечать не на что: последним в чате должно быть непустое сообщение пользователя.',
      },
    });
    expect(generationProblems.map(new NothingToContinueError(CHAT_ID))).toEqual({
      statusCode: 409,
      body: {
        code: 'nothing_to_continue',
        message: 'Продолжать нечего: последнее сообщение в чате должно быть непустым ответом персонажа.',
      },
    });
    expect(generationProblems.map(new ChatTranscriptEmptyError(CHAT_ID))).toEqual({
      statusCode: 409,
      body: { code: 'chat_empty', message: 'В чате нет сообщений, по которым можно придумать название.' },
    });
    expect(generationProblems.map(new ChatNotEmptyError(CHAT_ID))).toEqual({
      statusCode: 409,
      body: {
        code: 'chat_not_empty',
        message: 'В чате уже есть сообщения: первое сообщение генерируется только для пустого чата.',
      },
    });
  });

  it('answers an active job with 409 and that job beside the code and text', () => {
    expect(generationProblems.map(new ActiveGenerationJobExistsError(CHAT_ID, ACTIVE_JOB))).toEqual({
      statusCode: 409,
      body: {
        code: 'active_generation_job_exists',
        job: ACTIVE_JOB,
        message: 'В этом чате уже идёт генерация.',
      },
    });
  });

  it('answers a provider failure with 502 provider_generation_failed and its message', () => {
    expect(generationProblems.map(new ProviderGenerationError('Provider returned malformed JSON output.'))).toEqual({
      statusCode: 502,
      body: { code: 'provider_generation_failed', message: 'Provider returned malformed JSON output.' },
    });
  });

  it('answers what a provider explained, not the wording kept for the log', () => {
    const error = new ProviderGenerationError('Provider returned HTTP 400', {
      explanation: 'Provider returned HTTP 400: нет такой модели',
    });

    expect(generationProblems.map(error)?.body).toEqual({
      code: 'provider_generation_failed',
      message: 'Provider returned HTTP 400: нет такой модели',
    });
  });

  it.each([
    '',
    ' \n',
  ])('answers a provider failure that explains nothing (%j) with a fixed Russian text', (explanation) => {
    const error = new ProviderGenerationError('Provider stream reported an error.', { explanation });

    expect(generationProblems.map(error)?.body).toEqual({
      code: 'provider_generation_failed',
      message: 'Провайдер сообщил об ошибке без описания.',
    });
  });

  it('answers a reply the changed chat could not take with 409 and says which text was lost', () => {
    expect(generationProblems.map(new ChatChangedDuringGenerationError(CHAT_ID, 'reply'))).toEqual({
      statusCode: 409,
      body: {
        code: 'chat_changed_during_generation',
        message: 'Чат изменился во время генерации — ответ не был сохранён.',
      },
    });
    expect(generationProblems.map(new ChatChangedDuringGenerationError(CHAT_ID, 'continuation'))?.body).toEqual({
      code: 'chat_changed_during_generation',
      message: 'Чат изменился во время генерации — продолжение не было сохранено.',
    });
  });

  it('answers a reply cut off at the token limit as a provider failure that names the limit', () => {
    expect(generationProblems.map(new ProviderReplyTruncatedError())).toEqual({
      statusCode: 502,
      body: {
        code: 'provider_generation_failed',
        message: 'Ответ модели упёрся в лимит токенов и оборвался. Попробуйте ещё раз.',
      },
    });
  });

  it('answers an unknown job with 404 generation_job_not_found without echoing the id', () => {
    expect(generationProblems.map(new GenerationJobNotFoundError(ACTIVE_JOB.id))).toEqual({
      statusCode: 404,
      body: { code: 'generation_job_not_found', message: 'Задача генерации не найдена.' },
    });
  });

  it('leaves an error whose message only looks like a generation one to the unexpected-error path', () => {
    expect(generationProblems.map(new Error('Задача генерации не найдена.'))).toBeNull();
    expect(generationProblems.map(new Error('В этом чате уже идёт генерация.'))).toBeNull();
  });
});
