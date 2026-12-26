import { chargedEntryText, chargedHeadingText } from './lorebook-texts.js';
import type { TriggeredLorebook, TriggeredLorebookEntry } from './select-triggered-lorebooks.js';

export interface LorebookRoom {
  readonly tokens: number;
  tokensOf(chargedText: string): number;
}

interface LorebookChoice {
  readonly keptEntries: Set<TriggeredLorebookEntry>;
  readonly lorebook: TriggeredLorebook;
}

export function chooseLorebookEntries(
  lorebooks: readonly TriggeredLorebook[],
  { tokens, tokensOf }: LorebookRoom,
): TriggeredLorebook[] {
  const choices = lorebooks.map((lorebook): LorebookChoice => ({ keptEntries: new Set(), lorebook }));
  const ranked = choices
    .flatMap((choice) => choice.lorebook.entries.map((entry) => ({ choice, entry })))
    .sort((left, right) => right.entry.priority - left.entry.priority);
  let tokensLeft = tokens;

  for (const { choice, entry } of ranked) {
    const headingTokens = choice.keptEntries.size === 0 ? tokensOf(chargedHeadingText(choice.lorebook.name)) : 0;
    const cost = headingTokens + tokensOf(chargedEntryText(entry));

    if (cost <= tokensLeft) {
      tokensLeft -= cost;
      choice.keptEntries.add(entry);
    }
  }

  return choices.flatMap(({ keptEntries, lorebook }) =>
    keptEntries.size > 0
      ? [{ entries: lorebook.entries.filter((entry) => keptEntries.has(entry)), name: lorebook.name }]
      : [],
  );
}
