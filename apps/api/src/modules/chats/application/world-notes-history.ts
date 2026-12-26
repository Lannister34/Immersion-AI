import type {
  ChatWorldNotesRecord,
  WorldNotesCoverageRecord,
  WorldNotesSnapshotRecord,
} from '../domain/chat-records.js';

export const WORLD_NOTES_HISTORY_MAX_SNAPSHOTS = 100;
export const WORLD_NOTES_HISTORY_MAX_TEXT_LENGTH = 80_000;

export function sameWorldNotesAnchor(
  left: WorldNotesCoverageRecord | null,
  right: WorldNotesCoverageRecord | null,
): boolean {
  const leftCount = left?.messageCount ?? 0;
  const rightCount = right?.messageCount ?? 0;

  if (leftCount === 0 || rightCount === 0) {
    return leftCount === rightCount;
  }

  return leftCount === rightCount && left?.lastMessageHash === right?.lastMessageHash;
}

export function boundWorldNotesHistory(history: readonly WorldNotesSnapshotRecord[]): WorldNotesSnapshotRecord[] {
  const texts = new Set<string>();
  let textLength = 0;
  let kept = 0;

  for (const snapshot of history.slice(-WORLD_NOTES_HISTORY_MAX_SNAPSHOTS).reverse()) {
    if (!texts.has(snapshot.text)) {
      if (textLength + snapshot.text.length > WORLD_NOTES_HISTORY_MAX_TEXT_LENGTH) {
        break;
      }
      texts.add(snapshot.text);
      textLength += snapshot.text.length;
    }
    kept += 1;
  }

  return history.slice(history.length - kept);
}

function snapshotOf(notes: ChatWorldNotesRecord): WorldNotesSnapshotRecord {
  return {
    anchor: notes.anchor,
    chronicle: notes.chronicle,
    coverage: notes.coverage,
    text: notes.text,
    updatedAt: notes.updatedAt,
    updatedBy: notes.updatedBy,
  };
}

export function recordWorldNotesSnapshot(
  current: ChatWorldNotesRecord,
  next: WorldNotesSnapshotRecord,
): ChatWorldNotesRecord {
  const written = current.updatedBy !== null || current.text !== '';
  const keepsCurrent = written && !sameWorldNotesAnchor(current.anchor, next.anchor);

  return {
    ...current,
    ...next,
    history: keepsCurrent ? boundWorldNotesHistory([...current.history, snapshotOf(current)]) : current.history,
  };
}
