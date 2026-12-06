import type { ProviderGenerationError } from '../generation-errors.js';
import { applyWorldNotesEdits } from './apply-world-notes-edits.js';
import { hasWorldNotesContent } from './world-notes-document.js';
import type { WorldNotesEditIssue } from './world-notes-edit-applier.js';
import type { WorldNotesParseIssue } from './world-notes-edit-collector.js';
import { parseWorldNotesModelOutput } from './world-notes-edit-protocol.js';
import {
  worldNotesEmptyAnswerError,
  worldNotesNotEditsError,
  worldNotesWipedError,
} from './world-notes-update-errors.js';

export interface WorldNotesModelEditsInput {
  readonly chronicleOpen: boolean;
  readonly currentText: string;
  readonly pinned: string;
}

export type WorldNotesIssue = WorldNotesEditIssue | WorldNotesParseIssue;

export type WorldNotesModelEditsOutcome =
  | {
      readonly chronicleWritten: boolean;
      readonly issues: readonly WorldNotesIssue[];
      readonly kind: 'resolved';
      readonly text: string | null;
    }
  | { readonly error: ProviderGenerationError; readonly issues: readonly WorldNotesIssue[]; readonly kind: 'refused' };

export function resolveWorldNotesModelEdits(
  content: string,
  { chronicleOpen, currentText, pinned }: WorldNotesModelEditsInput,
): WorldNotesModelEditsOutcome {
  const output = parseWorldNotesModelOutput(content);

  if (output.kind === 'empty') {
    return { error: worldNotesEmptyAnswerError(), issues: [], kind: 'refused' };
  }

  if (output.kind === 'unchanged') {
    return { chronicleWritten: false, issues: [], kind: 'resolved', text: null };
  }

  const result = applyWorldNotesEdits(currentText, output.edits, { chronicleOpen, pinned });
  const issues = [...output.issues, ...result.issues];

  if (result.applied === 0) {
    return issues.length === 0
      ? { chronicleWritten: false, issues, kind: 'resolved', text: null }
      : { error: worldNotesNotEditsError(), issues, kind: 'refused' };
  }

  if (!hasWorldNotesContent(result.text)) {
    return { error: worldNotesWipedError(), issues, kind: 'refused' };
  }

  return { chronicleWritten: result.chronicleWritten, issues, kind: 'resolved', text: result.text };
}
