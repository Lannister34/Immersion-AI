import {
  normalizeWorldNotesLine,
  parseWorldNotesDocument,
  renderWorldNotesDocument,
  type WorldNotesDocument,
} from './world-notes-document.js';
import type { WorldNotesEdit } from './world-notes-edit.js';
import {
  type ApplyWorldNotesEditsOptions,
  WorldNotesEditApplier,
  type WorldNotesEditContext,
  type WorldNotesEditIssue,
} from './world-notes-edit-applier.js';

export interface ApplyWorldNotesEditsResult {
  readonly applied: number;
  readonly chronicleWritten: boolean;
  readonly issues: WorldNotesEditIssue[];
  readonly text: string;
}
function pinnedLinesOf(pinned: string): Set<string> {
  return new Set(
    pinned
      .split(/\r?\n/u)
      .map(normalizeWorldNotesLine)
      .filter((line) => line.length > 0),
  );
}

function needsFinalLineBreak(text: string): boolean {
  return text.includes('\r\n') && !text.endsWith('\n');
}

function rendered(document: WorldNotesDocument, padded: boolean): string {
  const text = renderWorldNotesDocument(document);
  return padded && text.endsWith('\r\n') ? text.slice(0, -2) : text;
}

export function applyWorldNotesEdits(
  text: string,
  edits: readonly WorldNotesEdit[],
  options: ApplyWorldNotesEditsOptions,
): ApplyWorldNotesEditsResult {
  const padded = needsFinalLineBreak(text);
  const context: WorldNotesEditContext = {
    applied: 0,
    chronicleWritten: false,
    document: parseWorldNotesDocument(padded ? `${text}\r\n` : text),
    issues: [],
    options,
    pinnedLines: pinnedLinesOf(options.pinned),
  };
  const applier = new WorldNotesEditApplier(context);

  for (const edit of edits) {
    applier.apply(edit);
  }

  return {
    applied: context.applied,
    chronicleWritten: context.chronicleWritten,
    issues: context.issues,
    text: context.applied === 0 ? text : rendered(context.document, padded),
  };
}
