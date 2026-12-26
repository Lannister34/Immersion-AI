import { nonBlankText } from './non-blank-text.js';

export function trimmedTexts(values: readonly unknown[]): string[] {
  return values.flatMap((value) => {
    const text = nonBlankText(value);
    return text === null ? [] : [text.trim()];
  });
}
