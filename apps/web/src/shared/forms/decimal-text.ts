import { z } from 'zod';

const DECIMAL_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu;

export function parseDecimalText(text: string): number | undefined {
  const normalized = text.trim().replace(',', '.');
  if (normalized.length === 0) return undefined;
  return DECIMAL_TEXT.test(normalized) ? Number(normalized) : Number.NaN;
}

export function decimalTextSchema<TOutput>(target: z.ZodType<TOutput, number>): z.ZodType<TOutput, string> {
  return z.string().transform(parseDecimalText).pipe(target);
}
