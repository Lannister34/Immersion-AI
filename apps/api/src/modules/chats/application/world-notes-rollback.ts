import type {
  ChatMessageRecord,
  ChatWorldNotesRecord,
  WorldNotesChronicleRecord,
  WorldNotesCoverageRecord,
  WorldNotesSnapshotRecord,
} from '../domain/chat-records.js';
import { isWorldNotesCoverageConsistent, worldNotesMessageHash } from './world-notes-coverage.js';

type CoveredMessage = Pick<ChatMessageRecord, 'content' | 'role'>;

export type WorldNotesTranscriptChange =
  | { readonly kind: 'deleted'; readonly messageIndex: number }
  | { readonly kind: 'extended'; readonly messageIndex: number; readonly previous: CoveredMessage };

interface PointShift {
  readonly changed: boolean;
  readonly point: WorldNotesCoverageRecord | null;
  readonly removed: boolean;
}

function unchangedPoint(point: WorldNotesCoverageRecord | null): PointShift {
  return { changed: false, point, removed: false };
}

function shiftPoint(
  point: WorldNotesCoverageRecord | null,
  change: WorldNotesTranscriptChange | null,
  messages: readonly CoveredMessage[],
): PointShift {
  if (point === null || change === null) {
    return unchangedPoint(point);
  }

  if (change.kind === 'deleted') {
    if (point.messageCount === change.messageIndex) {
      return { changed: true, point, removed: true };
    }
    return point.messageCount > change.messageIndex
      ? { changed: true, point: { ...point, messageCount: point.messageCount - 1 }, removed: false }
      : unchangedPoint(point);
  }

  const extended = messages[change.messageIndex - 1];
  if (
    extended === undefined ||
    point.messageCount !== change.messageIndex ||
    point.lastMessageHash !== worldNotesMessageHash(change.previous)
  ) {
    return unchangedPoint(point);
  }

  return { changed: true, point: { ...point, lastMessageHash: worldNotesMessageHash(extended) }, removed: false };
}

function shiftChronicle(
  chronicle: WorldNotesChronicleRecord | null,
  change: WorldNotesTranscriptChange | null,
): WorldNotesChronicleRecord | null {
  if (chronicle === null || change?.kind !== 'deleted' || change.messageIndex > chronicle.to) {
    return chronicle;
  }
  return {
    from: change.messageIndex > chronicle.from ? chronicle.from : chronicle.from - 1,
    to: chronicle.to - 1,
  };
}

interface ShiftedSnapshot {
  readonly changed: boolean;
  readonly inPlace: boolean;
  readonly snapshot: WorldNotesSnapshotRecord;
}

function shiftSnapshot(
  snapshot: WorldNotesSnapshotRecord,
  change: WorldNotesTranscriptChange | null,
  messages: readonly CoveredMessage[],
): ShiftedSnapshot {
  const anchor = shiftPoint(snapshot.anchor, change, messages);
  const coverage = change?.kind === 'deleted' ? shiftPoint(snapshot.coverage, change, messages) : null;
  const coverageShifted = coverage?.changed === true && !coverage.removed;
  const chronicle = shiftChronicle(snapshot.chronicle, change);

  return {
    changed: anchor.changed || coverageShifted || chronicle !== snapshot.chronicle,
    inPlace: !anchor.removed && isWorldNotesCoverageConsistent(anchor.point, messages),
    snapshot: {
      anchor: anchor.point,
      chronicle,
      coverage: coverageShifted ? coverage.point : snapshot.coverage,
      text: snapshot.text,
      updatedAt: snapshot.updatedAt,
      updatedBy: snapshot.updatedBy,
    },
  };
}

function emptyNotes(notes: ChatWorldNotesRecord): ChatWorldNotesRecord {
  return {
    ...notes,
    anchor: null,
    chronicle: { from: 0, to: 0 },
    coverage: null,
    history: [],
    revision: notes.text === '' ? notes.revision : notes.revision + 1,
    text: '',
    updatedAt: null,
    updatedBy: null,
  };
}

export function reconcileWorldNotesWithTranscript(
  notes: ChatWorldNotesRecord,
  messages: readonly CoveredMessage[],
  change: WorldNotesTranscriptChange | null = null,
): ChatWorldNotesRecord {
  const current = shiftSnapshot(notes, change, messages);
  const shiftedHistory = notes.history.map((snapshot) => shiftSnapshot(snapshot, change, messages));
  const history = shiftedHistory.filter((entry) => entry.inPlace).map((entry) => entry.snapshot);
  const historyChanged =
    history.length !== notes.history.length || shiftedHistory.some((entry) => entry.inPlace && entry.changed);

  if (current.inPlace) {
    return current.changed || historyChanged ? { ...notes, ...current.snapshot, history } : notes;
  }

  const restored = history.at(-1);
  if (restored === undefined) {
    return emptyNotes(notes);
  }

  return {
    ...notes,
    ...restored,
    history: history.slice(0, -1),
    revision: restored.text === notes.text ? notes.revision : notes.revision + 1,
  };
}
