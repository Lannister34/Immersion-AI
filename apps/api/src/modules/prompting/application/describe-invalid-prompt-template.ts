import type {
  InvalidPromptTemplateError,
  PromptTemplateDefect,
  PromptTemplateField,
} from '@immersion/domain/prompting';

const FIELD_LABELS: Readonly<Record<PromptTemplateField, string>> = {
  'character-first-message': '«Первая фраза» карточки персонажа',
  'character-system-prompt': '«System Prompt» карточки персонажа',
  'chat-system-prompt': '«Итоговый промпт» этого чата',
  'library-prompt-text': '«Текст промпта» в библиотеке',
  'profile-system-prompt': '«System Prompt» в настройках',
  'scenario-first-message': '«Первая фраза» сценария',
};

const DEFECT_DESCRIPTIONS: Readonly<Record<PromptTemplateDefect, string>> = {
  'nested-condition': 'новый блок {{#if …}} открыт раньше, чем закрыт предыдущий, а вложенные блоки не поддерживаются',
  'stray-condition-end': '{{/if}} стоит без открывающего {{#if …}}',
  'unclosed-condition': 'блок {{#if …}} не закрыт — добавьте {{/if}}',
};

export function describeInvalidPromptTemplate({ field, reason }: InvalidPromptTemplateError): string {
  return `Ошибка в поле ${FIELD_LABELS[field]}: ${DEFECT_DESCRIPTIONS[reason.defect]}. Место ошибки: «${reason.nearText}».`;
}
