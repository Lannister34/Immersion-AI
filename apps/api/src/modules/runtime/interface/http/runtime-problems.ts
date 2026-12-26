import { problem } from '../../../../platform/http/problem.js';
import { createProblemTable, type ProblemTable, problemFor } from '../../../../platform/http/problem-table.js';
import {
  DirectoryPickerFailedError,
  GenerationInProgressError,
  PathPickerUnsupportedError,
  RuntimeBinaryMissingError,
  RuntimeContextApplyFailedError,
  RuntimeLaunchUnknownError,
  RuntimeLogNotWrittenError,
  RuntimeLogUnreadableError,
  RuntimeModelNotFoundError,
  RuntimeNotRunningError,
  RuntimeProjectorNotFoundError,
} from '../../application/runtime-errors.js';

export const runtimeProblems: ProblemTable = createProblemTable(
  problemFor(RuntimeModelNotFoundError, (error) => problem(400, 'runtime_model_not_found', error.message)),
  problemFor(RuntimeProjectorNotFoundError, (error) => problem(400, 'runtime_projector_not_found', error.message)),
  problemFor(RuntimeBinaryMissingError, (error) => problem(409, 'runtime_unavailable', error.message)),
  problemFor(RuntimeLogNotWrittenError, (error) => problem(409, 'runtime_log_not_written', error.message)),
  problemFor(RuntimeLogUnreadableError, (error) => problem(500, 'runtime_log_unreadable', error.message)),
  problemFor(RuntimeNotRunningError, (error) => problem(409, 'runtime_not_running', error.message)),
  problemFor(RuntimeLaunchUnknownError, (error) => problem(409, 'runtime_launch_unknown', error.message)),
  problemFor(GenerationInProgressError, (error) => problem(409, 'generation_in_progress', error.message)),
  problemFor(RuntimeContextApplyFailedError, (error) => problem(502, 'runtime_context_apply_failed', error.message)),
  problemFor(PathPickerUnsupportedError, () =>
    problem(
      501,
      'directory_picker_unsupported',
      'Системный диалог выбора каталога недоступен на этой платформе — введите путь вручную.',
    ),
  ),
  problemFor(DirectoryPickerFailedError, () =>
    problem(
      502,
      'directory_picker_failed',
      'Не удалось открыть системный диалог выбора каталога. Введите путь вручную.',
    ),
  ),
);
