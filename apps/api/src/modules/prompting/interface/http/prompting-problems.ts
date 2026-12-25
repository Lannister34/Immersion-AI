import { InvalidPromptTemplateError } from '@immersion/domain/prompting';

import { problem } from '../../../../platform/http/problem.js';
import { createProblemTable, type ProblemTable, problemFor } from '../../../../platform/http/problem-table.js';
import { describeInvalidPromptTemplate } from '../../application/describe-invalid-prompt-template.js';
import { InvalidChatGenerationSettingsResolutionError } from '../../application/resolve-chat-generation-settings.js';

export const promptingProblems: ProblemTable = createProblemTable(
  problemFor(InvalidChatGenerationSettingsResolutionError, (error) =>
    problem(409, 'invalid_chat_generation_settings', error.message),
  ),
  problemFor(InvalidPromptTemplateError, (error) => ({
    ...problem(422, 'invalid_prompt_template', describeInvalidPromptTemplate(error)),
    loggedMessage: error.message,
  })),
);
