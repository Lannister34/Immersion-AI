import { ActiveGenerationJobProblemSchema } from '@immersion/contracts/generation';

import { contractProblem, problem } from '../../../../platform/http/problem.js';
import { createProblemTable, type ProblemTable, problemFor } from '../../../../platform/http/problem-table.js';
import {
  ChatChangedDuringGenerationError,
  ChatNotEmptyError,
  ChatTranscriptEmptyError,
  GenerationJobNotFoundError,
  NoAssistantMessageToRegenerateError,
  NothingToAnswerError,
  NothingToContinueError,
  PromptExceedsContextError,
  ProviderGenerationError,
} from '../../application/generation-errors.js';
import { ActiveGenerationJobExistsError } from '../../application/generation-job-registry.js';

const UNEXPLAINED_PROVIDER_FAILURE_MESSAGE = 'Провайдер сообщил об ошибке без описания.';

export const generationProblems: ProblemTable = createProblemTable(
  problemFor(NoAssistantMessageToRegenerateError, () =>
    problem(
      409,
      'no_assistant_message_to_regenerate',
      'Перегенерировать нечего: чат не заканчивается ответом персонажа на сообщение пользователя.',
    ),
  ),
  problemFor(NothingToAnswerError, () =>
    problem(
      409,
      'nothing_to_answer',
      'Отвечать не на что: последним в чате должно быть непустое сообщение пользователя.',
    ),
  ),
  problemFor(NothingToContinueError, () =>
    problem(
      409,
      'nothing_to_continue',
      'Продолжать нечего: последнее сообщение в чате должно быть непустым ответом персонажа.',
    ),
  ),
  problemFor(ChatTranscriptEmptyError, (error) => problem(409, 'chat_empty', error.message)),
  problemFor(ChatNotEmptyError, (error) => problem(409, 'chat_not_empty', error.message)),
  problemFor(ChatChangedDuringGenerationError, (error) =>
    problem(409, 'chat_changed_during_generation', error.message),
  ),
  problemFor(ActiveGenerationJobExistsError, (error) =>
    contractProblem(409, ActiveGenerationJobProblemSchema, {
      code: 'active_generation_job_exists',
      message: 'В этом чате уже идёт генерация.',
      job: error.job,
    }),
  ),
  problemFor(PromptExceedsContextError, (error) => problem(409, 'prompt_exceeds_context', error.message)),
  problemFor(ProviderGenerationError, ({ explanation }) =>
    problem(
      502,
      'provider_generation_failed',
      explanation.trim() === '' ? UNEXPLAINED_PROVIDER_FAILURE_MESSAGE : explanation,
    ),
  ),
  problemFor(GenerationJobNotFoundError, () =>
    problem(404, 'generation_job_not_found', 'Задача генерации не найдена.'),
  ),
);
