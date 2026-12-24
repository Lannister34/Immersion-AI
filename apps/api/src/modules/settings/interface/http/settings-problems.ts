import { problem } from '../../../../platform/http/problem.js';
import { createProblemTable, type ProblemTable, problemFor } from '../../../../platform/http/problem-table.js';
import { ReplyLimitExceedsContextError } from '../../application/reply-limit-exceeds-context-error.js';
import { UnreadableUserSettingsError } from '../../application/unreadable-user-settings-error.js';
import { UserSettingsReadFailedError } from '../../application/user-settings-read-failed-error.js';
import { LastSamplerPresetError } from '../../domain/last-sampler-preset-error.js';
import { ModelBindingNotFoundError } from '../../domain/model-binding-not-found-error.js';
import { SamplerPresetNotFoundError } from '../../domain/sampler-preset-not-found-error.js';

const UNREADABLE_USER_SETTINGS_MESSAGE =
  'Файл user-settings.json не читается как JSON-объект, поэтому изменения не сохранены. Исправьте JSON в этом файле — до тех пор показываются значения по умолчанию.';
const USER_SETTINGS_UNAVAILABLE_MESSAGE =
  'Не удалось прочитать user-settings.json, поэтому изменения не сохранены. Повторите попытку.';

export const settingsProblems: ProblemTable = createProblemTable(
  problemFor(SamplerPresetNotFoundError, (error) => problem(404, 'sampler_preset_not_found', error.message)),
  problemFor(LastSamplerPresetError, (error) => problem(409, 'last_sampler_preset', error.message)),
  problemFor(ReplyLimitExceedsContextError, (error) => problem(400, 'reply_limit_exceeds_context', error.message)),
  problemFor(ModelBindingNotFoundError, (error) => problem(404, 'model_binding_not_found', error.message)),
  problemFor(UnreadableUserSettingsError, () =>
    problem(409, 'user_settings_unreadable', UNREADABLE_USER_SETTINGS_MESSAGE),
  ),
  problemFor(UserSettingsReadFailedError, () =>
    problem(503, 'user_settings_unavailable', USER_SETTINGS_UNAVAILABLE_MESSAGE),
  ),
);
