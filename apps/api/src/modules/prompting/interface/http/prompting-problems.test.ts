import { assertWritablePromptTemplate } from '@immersion/domain/prompting';
import { describe, expect, it } from 'vitest';

import { InvalidChatGenerationSettingsResolutionError } from '../../application/resolve-chat-generation-settings.js';
import { promptingProblems } from './prompting-problems.js';

function refusedTemplate(template: string): unknown {
  try {
    assertWritablePromptTemplate({ field: 'scenario-first-message', stored: null, template });
  } catch (error) {
    return error;
  }
  throw new Error('The template was accepted.');
}

describe('promptingProblems', () => {
  it('answers a chat bound to a missing sampler preset with 409 invalid_chat_generation_settings naming it', () => {
    expect(promptingProblems.map(new InvalidChatGenerationSettingsResolutionError('пресет-удалён'))).toEqual({
      statusCode: 409,
      body: {
        code: 'invalid_chat_generation_settings',
        message: 'Предустановка, выбранная для чата, не найдена: пресет-удалён',
      },
    });
  });

  it.each([
    ['{{#if user}}Привет', 'блок {{#if …}} не закрыт — добавьте {{/if}}. Место ошибки: «{{#if user}}Привет».'],
    ['Привет{{/if}}', '{{/if}} стоит без открывающего {{#if …}}. Место ошибки: «Привет{{/if}}».'],
    [
      '{{#if user}}{{#if char}}',
      'новый блок {{#if …}} открыт раньше, чем закрыт предыдущий, а вложенные блоки не поддерживаются. Место ошибки: «{{#if user}}{{#if char}}».',
    ],
  ])('answers the malformed template %j with 422 naming the field, the defect and the place', (template, reason) => {
    expect(promptingProblems.map(refusedTemplate(template))).toEqual({
      body: { code: 'invalid_prompt_template', message: `Ошибка в поле «Первая фраза» сценария: ${reason}` },
      loggedMessage: expect.stringMatching(/^Malformed prompt template in scenario-first-message: [^а-яё]+$/i),
      statusCode: 422,
    });
  });

  it('leaves an error whose message only looks like a prompting one to the unexpected-error path', () => {
    expect(promptingProblems.map(new Error('Предустановка, выбранная для чата, не найдена: default'))).toBeNull();
  });
});
