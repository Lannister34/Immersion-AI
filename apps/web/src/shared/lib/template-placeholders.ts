import { TEMPLATE_VARIABLE_KEYS, type TemplateVariableAlias } from '@immersion/contracts/templates';

export const TEMPLATE_PLACEHOLDER_TITLES: Readonly<Record<TemplateVariableAlias, string>> = {
  char: 'Имя персонажа чата',
  description: 'Описание персонажа',
  mesExample: 'Примеры диалогов персонажа',
  personality: 'Личность персонажа',
  scenario: 'Сцена из сценария чата или из карточки',
  user: 'Имя пользователя из профиля',
  userPersona: 'Описание персоны из профиля',
};

const TOKEN_PATTERN = /\{\{[^}]+\}\}/gu;
const CONDITION_PREFIX = '#if ';

export interface TemplateTextSegment {
  isPlaceholder: boolean;
  value: string;
}

export function templatePlaceholder(alias: TemplateVariableAlias): string {
  return `{{${alias}}}`;
}

function variableNameIn(token: string): string {
  const content = token.slice(2, -2).trim();

  return content.startsWith(CONDITION_PREFIX) ? content.slice(CONDITION_PREFIX.length).trim() : content;
}

export function splitTemplateText(text: string, variables: readonly TemplateVariableAlias[]): TemplateTextSegment[] {
  const names = new Set<string>(variables.flatMap((alias) => [alias, TEMPLATE_VARIABLE_KEYS[alias]]));
  const segments: TemplateTextSegment[] = [];
  let cursor = 0;

  for (const match of text.matchAll(TOKEN_PATTERN)) {
    const [token] = match;
    if (!names.has(variableNameIn(token))) {
      continue;
    }

    segments.push(
      { isPlaceholder: false, value: text.slice(cursor, match.index) },
      { isPlaceholder: true, value: token },
    );
    cursor = match.index + token.length;
  }

  segments.push({ isPlaceholder: false, value: text.slice(cursor) });
  return segments.filter(({ value }) => value.length > 0);
}

export interface TemplateInsertResult {
  caret: number;
  value: string;
}

export function insertTemplatePlaceholder(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  placeholder: string,
): TemplateInsertResult {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));

  return {
    caret: start + placeholder.length,
    value: `${value.slice(0, start)}${placeholder}${value.slice(end)}`,
  };
}
