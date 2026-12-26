import type { TriggeredLorebook, TriggeredLorebookEntry } from './select-triggered-lorebooks.js';

export const WORLD_CONTEXT_TITLE = 'World context:';

export function lorebookHeading(name: string): string {
  return `Lorebook «${name}»:`;
}

export function lorebookEntryLine({ content, keys }: TriggeredLorebookEntry): string {
  return `- (${keys.join(', ')}): ${content}`;
}

export function chargedHeadingText(name: string): string {
  return `${WORLD_CONTEXT_TITLE}\n\n${lorebookHeading(name)}\n`;
}

export function chargedEntryText(entry: TriggeredLorebookEntry): string {
  return `${lorebookEntryLine(entry)}\n`;
}

export function listChargedLorebookTexts(lorebooks: readonly TriggeredLorebook[]): string[] {
  const texts = lorebooks.flatMap(({ entries, name }) => [chargedHeadingText(name), ...entries.map(chargedEntryText)]);

  return [...new Set(texts)];
}
