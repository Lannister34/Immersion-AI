import { chargedTextsOf } from './lorebook-texts.js';
import type { TriggeredLorebook } from './select-triggered-lorebooks.js';

export function lorebookCharge(
  lorebooks: readonly TriggeredLorebook[],
  tokensOf: (chargedText: string) => number,
): number {
  return chargedTextsOf(lorebooks).reduce((total, text) => total + tokensOf(text), 0);
}
