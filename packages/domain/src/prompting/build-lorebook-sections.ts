import type { TriggeredLorebook } from './select-triggered-lorebooks.js';

export function buildLorebookSections(lorebooks: readonly TriggeredLorebook[]): string[] {
  return lorebooks.map(({ entries, name }) => {
    const lines = entries.map(({ content, keys }) => `- (${keys.join(', ')}): ${content}`);

    return `Lorebook «${name}»:\n${lines.join('\n')}`;
  });
}
