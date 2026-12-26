import type { LorebookEntryDto, SaveLorebookEntryCommand } from '@immersion/contracts/lorebooks';

export interface EditorEntry {
  content: string;
  enabled: boolean;
  id: string | null;
  keysText: string;
  loadedKeys: string[];
  priority: number;
}

function toKeysText(keys: readonly string[]): string {
  return keys.join(', ');
}

export function toEditorEntry({ content, enabled, id, keys, priority }: LorebookEntryDto): EditorEntry {
  return { content, enabled, id, keysText: toKeysText(keys), loadedKeys: keys, priority };
}

export function newEditorEntry(content = '', keys: readonly string[] = []): EditorEntry {
  return { content, enabled: true, id: null, keysText: toKeysText(keys), loadedKeys: [], priority: 0 };
}

function toKeys({ keysText, loadedKeys }: EditorEntry): string[] {
  if (keysText === toKeysText(loadedKeys)) return loadedKeys;
  return keysText
    .split(',')
    .map((key) => key.trim())
    .filter((key) => key.length > 0);
}

export function toEntryCommand(entry: EditorEntry): SaveLorebookEntryCommand {
  return {
    content: entry.content,
    enabled: entry.enabled,
    id: entry.id,
    keys: toKeys(entry),
    priority: Number.isFinite(entry.priority) ? Math.trunc(entry.priority) : 0,
  };
}
