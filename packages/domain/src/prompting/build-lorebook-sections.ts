import { lorebookEntryLine, lorebookHeading } from './lorebook-texts.js';
import type { TriggeredLorebook } from './select-triggered-lorebooks.js';

export function buildLorebookSections(lorebooks: readonly TriggeredLorebook[]): string[] {
  return lorebooks.map(({ entries, name }) => [lorebookHeading(name), ...entries.map(lorebookEntryLine)].join('\n'));
}
