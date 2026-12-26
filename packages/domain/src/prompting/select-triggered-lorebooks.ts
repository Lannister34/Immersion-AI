import { foldSearchText } from './fold-search-text.js';

const LOREBOOK_TRIGGER_LOOKBACK = 16;

export interface PromptLorebookEntry {
  readonly content: string;
  readonly enabled: boolean;
  readonly keys: readonly string[];
  readonly priority: number;
}

export interface PromptLorebook {
  readonly entries: readonly PromptLorebookEntry[];
  readonly name: string;
}

export type TriggeredLorebookEntry = Omit<PromptLorebookEntry, 'enabled'>;

export interface TriggeredLorebook {
  readonly entries: readonly TriggeredLorebookEntry[];
  readonly name: string;
}

export interface LorebookTriggerMessage {
  readonly content: string;
}

function isTriggered({ content, enabled, keys }: PromptLorebookEntry, foldedText: string): boolean {
  return (
    enabled &&
    content.trim().length > 0 &&
    keys.map((key) => foldSearchText(key.trim())).some((key) => key.length > 0 && foldedText.includes(key))
  );
}

export function selectTriggeredLorebooks(
  lorebooks: readonly PromptLorebook[],
  messages: readonly LorebookTriggerMessage[],
): TriggeredLorebook[] {
  const foldedText = foldSearchText(
    messages
      .slice(-LOREBOOK_TRIGGER_LOOKBACK)
      .map(({ content }) => content)
      .join('\n'),
  );

  return lorebooks.flatMap(({ entries, name }) => {
    const triggered = entries
      .filter((entry) => isTriggered(entry, foldedText))
      .map(({ content, keys, priority }) => ({ content: content.trim(), keys, priority }))
      .sort((left, right) => right.priority - left.priority);

    return triggered.length > 0 ? [{ entries: triggered, name }] : [];
  });
}
