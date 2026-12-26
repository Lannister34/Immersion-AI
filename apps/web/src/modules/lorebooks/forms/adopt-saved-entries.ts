import { type EditorEntry, toEntryCommand } from './editor-entry';

export interface SavedEntries {
  readonly saved: readonly EditorEntry[];
  readonly submitted: readonly EditorEntry[];
}

function valuesText(entry: EditorEntry): string {
  return JSON.stringify({ ...toEntryCommand(entry), id: null });
}

export function adoptSavedEntries(current: readonly EditorEntry[], { saved, submitted }: SavedEntries): EditorEntry[] {
  const unclaimed = new Set(saved);
  const savedBySubmitted = new Map<EditorEntry, EditorEntry>();

  function claim(entry: EditorEntry, isSaved: (candidate: EditorEntry) => boolean): void {
    const values = valuesText(entry);
    const match = [...unclaimed].find((candidate) => isSaved(candidate) && valuesText(candidate) === values);
    if (!match) return;
    unclaimed.delete(match);
    savedBySubmitted.set(entry, match);
  }

  for (const entry of submitted) claim(entry, ({ id }) => id === entry.id);
  for (const entry of submitted) {
    if (!savedBySubmitted.has(entry)) claim(entry, () => true);
  }
  return current.map((entry) => savedBySubmitted.get(entry) ?? entry);
}
