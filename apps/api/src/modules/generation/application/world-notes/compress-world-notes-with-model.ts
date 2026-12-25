import type { FittingChatReplyPlan } from '../chat-reply-generation.js';
import { applyWorldNotesEdits } from './apply-world-notes-edits.js';
import { requestWorldNotesCompletion, type WorldNotesCompletionOptions } from './request-world-notes-completion.js';
import type { WorldNotesIssue } from './resolve-world-notes-model-edits.js';
import { planWorldNotesCompression } from './world-notes-compression.js';
import { hasWorldNotesContent } from './world-notes-document.js';
import type { WorldNotesEditKind } from './world-notes-edit.js';
import { parseWorldNotesModelOutput } from './world-notes-edit-protocol.js';
import { WORLD_NOTES_SIZE_CAP } from './world-notes-sections.js';
import { worldNotesTooLongError } from './world-notes-update-errors.js';

const COMPRESSION_KINDS: ReadonlySet<WorldNotesEditKind> = new Set(['remove', 'set']);

export interface CompressWorldNotesInput {
  readonly pinned: string;
  readonly plan: FittingChatReplyPlan;
  readonly text: string;
}

export interface CompressedWorldNotes {
  readonly issues: readonly WorldNotesIssue[];
  readonly text: string;
}

export async function compressWorldNotesWithModel(
  { pinned, plan, text }: CompressWorldNotesInput,
  completion: WorldNotesCompletionOptions,
): Promise<CompressedWorldNotes> {
  const compression = planWorldNotesCompression(text);
  if (compression === null) {
    throw worldNotesTooLongError();
  }

  const content = await requestWorldNotesCompletion(
    plan,
    [{ parts: [{ text: compression.instruction, type: 'text' }], role: 'user' }],
    completion,
  );
  const output = parseWorldNotesModelOutput(content);
  if (output.kind !== 'edits') {
    throw worldNotesTooLongError();
  }

  const result = applyWorldNotesEdits(text, output.edits, {
    allowedBlockIds: new Set(compression.targets.map((target) => target.blockId)),
    allowedKinds: COMPRESSION_KINDS,
    chronicleOpen: true,
    pinned,
  });

  if (result.text.length > WORLD_NOTES_SIZE_CAP || !hasWorldNotesContent(result.text)) {
    throw worldNotesTooLongError();
  }

  return { issues: [...output.issues, ...result.issues], text: result.text };
}
