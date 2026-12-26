import { assertWritablePromptTemplate } from '@immersion/domain/prompting';
import { describe, expect, it } from 'vitest';

import { InvalidChatGenerationSettingsResolutionError } from '../../prompting/index.js';
import { GenerationProviderUnavailableError } from '../../providers/index.js';
import {
  PromptExceedsContextError,
  ProviderGenerationError,
  ProviderReplyTruncatedError,
} from './generation-errors.js';
import { worldNotesUpdateFailureMessage } from './world-notes-update-failure.js';

describe('worldNotesUpdateFailureMessage', () => {
  it('passes on the message of errors written for the user', () => {
    const known = [
      new ProviderGenerationError('Провайдер не ответил.'),
      new ProviderReplyTruncatedError(),
      new PromptExceedsContextError({
        contextWindow: 4096,
        fixedPromptTokens: 5000,
        imageTokens: 0,
        maxTokens: 512,
        pendingContextSize: null,
        promptBudget: 3584,
        reason: 'system-exceeds-budget',
      }),
    ];

    for (const error of known) {
      expect(worldNotesUpdateFailureMessage(error)).toBe(error.message);
    }
  });

  it('keeps the message of provider and settings errors the reply path shows too', () => {
    const unavailable = new GenerationProviderUnavailableError('Провайдер не настроен.');
    const invalid = new InvalidChatGenerationSettingsResolutionError('missing-preset');

    expect(worldNotesUpdateFailureMessage(unavailable)).toBe(unavailable.message);
    expect(worldNotesUpdateFailureMessage(invalid)).toBe(invalid.message);
  });

  it('names the field and the defect of a malformed prompt template in the words of its form', () => {
    let refusal: unknown;
    try {
      assertWritablePromptTemplate({ field: 'chat-system-prompt', stored: null, template: 'Ты ведущий. {{/if}}' });
    } catch (error) {
      refusal = error;
    }

    expect(worldNotesUpdateFailureMessage(refusal)).toMatch(
      /^Ошибка в поле «Итоговый промпт» этого чата: .*«Ты ведущий/,
    );
  });

  it('hides the message of anything else', () => {
    expect(worldNotesUpdateFailureMessage(new Error("EPERM: rename 'D:\\data\\chats\\a.jsonl'"))).toBeNull();
    expect(worldNotesUpdateFailureMessage(new TypeError('x is undefined'))).toBeNull();
    expect(worldNotesUpdateFailureMessage('строка')).toBeNull();
  });

  it('hides a known error that carries no text, since the status needs a reason to show', () => {
    expect(worldNotesUpdateFailureMessage(new ProviderGenerationError(''))).toBeNull();
    expect(worldNotesUpdateFailureMessage(new ProviderGenerationError('  '))).toBeNull();
  });
});
