import type { z } from 'zod';

import { pluralRu, type RuPluralForms } from '../lib/plural';

type ZodIssue = z.core.$ZodIssue;
type SizeIssue = z.core.$ZodIssueTooBig | z.core.$ZodIssueTooSmall;

const REQUIRED_MESSAGE = 'Заполните поле';
const INVALID_VALUE_MESSAGE = 'Недопустимое значение';
const CHARACTERS: RuPluralForms = ['символа', 'символов', 'символов'];
const ITEMS: RuPluralForms = ['элемента', 'элементов', 'элементов'];

function formatBound(bound: number | bigint | Date): string {
  if (bound instanceof Date) return bound.toLocaleDateString('ru-RU');
  return bound.toLocaleString('ru-RU');
}

function describeInvalidType(issue: z.core.$ZodIssueInvalidType): string {
  if (issue.input === undefined) return REQUIRED_MESSAGE;
  if (issue.expected === 'int') return 'Нужно целое число';
  if (issue.expected === 'number') return 'Введите число';
  return INVALID_VALUE_MESSAGE;
}

function describeCount(issue: SizeIssue, bound: number, forms: RuPluralForms): string {
  const count = pluralRu(bound, forms);
  return issue.code === 'too_small' ? `Не меньше ${count}` : `Не больше ${count}`;
}

function describeTooSmall(issue: z.core.$ZodIssueTooSmall): string {
  const minimum = Number(issue.minimum);
  if (issue.origin === 'string') {
    return minimum <= 1 ? REQUIRED_MESSAGE : `Не короче ${pluralRu(minimum, CHARACTERS)}`;
  }
  if (issue.origin === 'array' || issue.origin === 'set') return describeCount(issue, minimum, ITEMS);
  return issue.inclusive === false ? `Больше ${formatBound(issue.minimum)}` : `Не меньше ${formatBound(issue.minimum)}`;
}

function describeTooBig(issue: z.core.$ZodIssueTooBig): string {
  const maximum = Number(issue.maximum);
  if (issue.origin === 'string') return `Не длиннее ${pluralRu(maximum, CHARACTERS)}`;
  if (issue.origin === 'array' || issue.origin === 'set') return describeCount(issue, maximum, ITEMS);
  return issue.inclusive === false ? `Меньше ${formatBound(issue.maximum)}` : `Не больше ${formatBound(issue.maximum)}`;
}

export function describeZodIssue(issue: ZodIssue): string {
  switch (issue.code) {
    case 'invalid_type':
      return describeInvalidType(issue);
    case 'too_small':
      return describeTooSmall(issue);
    case 'too_big':
      return describeTooBig(issue);
    case 'invalid_format':
      return 'Неверный формат';
    case 'not_multiple_of':
      return `Должно быть кратно ${formatBound(issue.divisor)}`;
    case 'invalid_value':
      return 'Выберите одно из допустимых значений';
    case 'custom':
      return issue.message;
    case 'unrecognized_keys':
    case 'invalid_union':
    case 'invalid_key':
    case 'invalid_element':
      return INVALID_VALUE_MESSAGE;
  }
}
