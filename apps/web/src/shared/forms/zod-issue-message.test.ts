import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { decimalTextSchema } from './decimal-text';
import { describeZodIssue } from './zod-issue-message';

function messageFor(schema: z.ZodType, input: unknown): string {
  const result = schema.safeParse(input, { reportInput: true });
  if (result.success) throw new Error('Expected the input to fail.');
  const [issue] = result.error.issues;
  if (!issue) throw new Error('Expected one issue.');
  return describeZodIssue(issue).replace(/ /gu, ' ');
}

describe('describeZodIssue', () => {
  it('names an emptied number field as unfilled, not as zero', () => {
    expect(messageFor(decimalTextSchema(z.number().min(0)), '')).toBe('Заполните поле');
    expect(messageFor(decimalTextSchema(z.number().min(0)), '   ')).toBe('Заполните поле');
  });

  it('asks for a number when the text is not one', () => {
    expect(messageFor(decimalTextSchema(z.number()), 'abc')).toBe('Введите число');
  });

  it('asks for a whole number when the contract keeps it whole', () => {
    expect(messageFor(decimalTextSchema(z.number().int()), '1,5')).toBe('Нужно целое число');
  });

  it('states the bound a number crossed', () => {
    expect(messageFor(z.number().max(1), 1.5)).toBe('Не больше 1');
    expect(messageFor(z.number().min(-5), -6)).toBe('Не меньше -5');
    expect(messageFor(z.number().int().positive(), 0)).toBe('Больше 0');
    expect(messageFor(z.number().max(10_000_000), 10_000_001)).toBe('Не больше 10 000 000');
  });

  it('states the length a text crossed', () => {
    expect(messageFor(z.string().trim().min(1), ' ')).toBe('Заполните поле');
    expect(messageFor(z.string().min(3), 'аб')).toBe('Не короче 3 символов');
    expect(messageFor(z.string().max(120), 'я'.repeat(121))).toBe('Не длиннее 120 символов');
    expect(messageFor(z.string().max(1), 'яя')).toBe('Не длиннее 1 символа');
  });

  it('asks to pick one of the offered values', () => {
    expect(messageFor(z.enum(['trim_middle', 'trim_start']), 'trim_end')).toBe('Выберите одно из допустимых значений');
  });

  it("keeps a custom check's own message", () => {
    const schema = z.string().refine((text) => text !== 'нет', { message: 'Так нельзя' });

    expect(messageFor(schema, 'нет')).toBe('Так нельзя');
  });
});
