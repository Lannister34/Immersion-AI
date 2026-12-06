import {
  isBlankWorldNotesLine,
  isEmptyWorldNotesBlock,
  normalizeWorldNotesLine,
  type WorldNotesBlock,
  type WorldNotesDocument,
  type WorldNotesSubsection,
  worldNotesBlockId,
  worldNotesLineText,
} from './world-notes-document.js';
import type { WorldNotesEdit, WorldNotesEditKind } from './world-notes-edit.js';
import {
  isWorldNotesLooseTextTitle,
  normalizeWorldNotesKey,
  WORLD_NOTES_SECTIONS,
  worldNotesSectionKeyOf,
} from './world-notes-sections.js';

export type WorldNotesEditIssueReason =
  | 'ambiguous-target'
  | 'chronicle-closed'
  | 'empty-body'
  | 'kind-not-allowed'
  | 'line-not-found'
  | 'missing-target'
  | 'outside-allowed-sections'
  | 'pinned-restated'
  | 'unknown-section'
  | 'whole-section-refused';

export interface WorldNotesEditIssue {
  readonly kind: WorldNotesEditKind;
  readonly reason: WorldNotesEditIssueReason;
}

export interface ApplyWorldNotesEditsOptions {
  readonly allowedBlockIds?: ReadonlySet<string>;
  readonly allowedKinds?: ReadonlySet<WorldNotesEditKind>;
  readonly chronicleOpen: boolean;
  readonly pinned: string;
}
type Lookup<T> = { readonly kind: 'found'; readonly value: T } | { readonly kind: 'absent' | 'ambiguous' };

export interface WorldNotesEditContext {
  readonly document: WorldNotesDocument;
  readonly options: ApplyWorldNotesEditsOptions;
  readonly pinnedLines: ReadonlySet<string>;
  readonly issues: WorldNotesEditIssue[];
  applied: number;
  chronicleWritten: boolean;
}

const WRITING_KINDS: ReadonlySet<WorldNotesEditKind> = new Set(['add', 'replace', 'set']);

function pick<T>(candidates: readonly T[]): Lookup<T> {
  if (candidates.length === 1) return { kind: 'found', value: candidates[0]! };
  return { kind: candidates.length === 0 ? 'absent' : 'ambiguous' };
}

function findBlock(document: WorldNotesDocument, section: string): Lookup<WorldNotesBlock> {
  const key = worldNotesSectionKeyOf(section);
  if (key !== null) {
    return pick(document.blocks.filter((block) => block.key === key));
  }

  if (isWorldNotesLooseTextTitle(section)) {
    return pick(
      document.blocks.filter(
        (block) =>
          !isEmptyWorldNotesBlock(block) && (block.heading === null || isWorldNotesLooseTextTitle(block.title)),
      ),
    );
  }

  const title = normalizeWorldNotesKey(section);
  return pick(
    document.blocks.filter(
      (block) => block.heading !== null && block.key === null && normalizeWorldNotesKey(block.title) === title,
    ),
  );
}

function findSubsection(block: WorldNotesBlock, name: string): Lookup<WorldNotesSubsection> {
  const wanted = normalizeWorldNotesKey(name);
  const exact = block.subsections.filter((subsection) => normalizeWorldNotesKey(subsection.name) === wanted);

  if (exact.length > 0) {
    return pick(exact);
  }

  return pick(
    block.subsections.filter((subsection) => {
      const known = normalizeWorldNotesKey(subsection.name);
      return known.startsWith(`${wanted} `) || wanted.startsWith(`${known} `);
    }),
  );
}

function withLineEnding(document: WorldNotesDocument, text: string): string {
  return document.crlf ? `${text}\r` : text;
}

function takeTrailingBlank(lines: string[]): string[] {
  let first = lines.length;
  while (first > 0 && isBlankWorldNotesLine(lines[first - 1]!)) first -= 1;
  return lines.splice(first);
}

function lastLinesOf(block: WorldNotesBlock): string[] {
  return block.subsections.at(-1)?.lines ?? block.lines;
}

function keepSeparator(lines: string[], separator: readonly string[]): void {
  if (takeTrailingBlank([...lines]).length === 0) lines.push(...separator);
}

function appendBlock(document: WorldNotesDocument, title: string): WorldNotesBlock {
  const previous = document.blocks.at(-1);
  const trailing = previous ? takeTrailingBlank(lastLinesOf(previous)) : [];
  if (previous) lastLinesOf(previous).push(withLineEnding(document, ''));
  const block: WorldNotesBlock = {
    heading: withLineEnding(document, `## ${title}`),
    key: worldNotesSectionKeyOf(title),
    lines: trailing,
    subsections: [],
    title,
  };
  document.blocks.push(block);
  return block;
}

function appendSubsection(document: WorldNotesDocument, block: WorldNotesBlock, name: string): WorldNotesSubsection {
  const trailing = takeTrailingBlank(lastLinesOf(block));
  const subsection: WorldNotesSubsection = {
    heading: withLineEnding(document, `### ${name}`),
    lines: trailing,
    name,
  };
  block.subsections.push(subsection);
  return subsection;
}

function insertLines(document: WorldNotesDocument, lines: string[], added: readonly string[]): void {
  const trailing = takeTrailingBlank(lines);
  lines.push(...added.map((line) => withLineEnding(document, line)), ...trailing);
}

function replaceAllLines(document: WorldNotesDocument, lines: string[], next: readonly string[]): void {
  const trailing = takeTrailingBlank(lines);
  lines.splice(0, lines.length, ...next.map((line) => withLineEnding(document, line)), ...trailing);
}

function findLine(lines: readonly string[], wanted: string): Lookup<number> {
  const normalized = normalizeWorldNotesLine(wanted);
  if (normalized.length === 0) return { kind: 'absent' };
  const indexes = lines.flatMap((line, index) => (isBlankWorldNotesLine(line) ? [] : [index]));
  const exact = indexes.filter((index) => normalizeWorldNotesLine(lines[index]!) === normalized);

  if (exact.length > 0) {
    return pick(exact);
  }

  return pick(indexes.filter((index) => normalizeWorldNotesLine(lines[index]!).startsWith(normalized)));
}

export class WorldNotesEditApplier {
  constructor(private readonly context: WorldNotesEditContext) {}

  apply(edit: WorldNotesEdit): void {
    const { document } = this.context;
    const before = cloneBlocks(document.blocks);
    const written = this.applyEdit(edit);

    if (written === null) {
      document.blocks.splice(0, document.blocks.length, ...before);
      return;
    }

    this.context.applied += 1;
    if (written === 'chronicle') this.context.chronicleWritten = true;
  }

  private applyEdit(edit: WorldNotesEdit): 'chronicle' | 'other' | null {
    const { options } = this.context;
    if (options.allowedKinds && !options.allowedKinds.has(edit.kind)) {
      this.report(edit, 'kind-not-allowed');
      return null;
    }

    const block = this.resolveBlock(edit);
    if (block === null) return null;

    if (options.allowedBlockIds && !options.allowedBlockIds.has(worldNotesBlockId(block))) {
      this.report(edit, 'outside-allowed-sections');
      return null;
    }

    const writesChronicle = block.key === 'chronicle' && WRITING_KINDS.has(edit.kind);
    if (writesChronicle && !options.chronicleOpen) {
      this.report(edit, 'chronicle-closed');
      return null;
    }

    if (!this.applyToBlock(edit, block)) return null;
    return writesChronicle ? 'chronicle' : 'other';
  }

  private report(edit: WorldNotesEdit, reason: WorldNotesEditIssueReason): void {
    this.context.issues.push({ kind: edit.kind, reason });
  }

  private resolveBlock(edit: WorldNotesEdit): WorldNotesBlock | null {
    const { document } = this.context;
    const found = findBlock(document, edit.target.section);

    if (found.kind === 'found') return found.value;
    if (found.kind === 'ambiguous') {
      this.report(edit, 'ambiguous-target');
      return null;
    }

    const key = worldNotesSectionKeyOf(edit.target.section);
    if (key === null) {
      this.report(edit, 'unknown-section');
      return null;
    }
    if (edit.kind !== 'add' && edit.kind !== 'set') {
      this.report(edit, 'missing-target');
      return null;
    }

    const spec = WORLD_NOTES_SECTIONS.find((candidate) => candidate.key === key)!;
    return appendBlock(document, spec.title);
  }

  private applyToBlock(edit: WorldNotesEdit, block: WorldNotesBlock): boolean {
    if (edit.target.name === null) {
      return this.applyToLines(edit, block.lines, () => this.removeBlock(edit, block));
    }

    if (block.heading === null) {
      this.report(edit, 'missing-target');
      return false;
    }

    const found = findSubsection(block, edit.target.name);
    if (found.kind === 'ambiguous') {
      this.report(edit, 'ambiguous-target');
      return false;
    }

    if (found.kind === 'found') {
      return this.applyToLines(edit, found.value.lines, () => this.removeSubsection(block, found.value));
    }

    if (edit.kind !== 'add' && edit.kind !== 'set') {
      this.report(edit, 'missing-target');
      return false;
    }

    const lines = this.writableLines(edit, []);
    if (lines === null) return false;
    insertLines(this.context.document, appendSubsection(this.context.document, block, edit.target.name).lines, lines);
    return true;
  }

  private writableLines(edit: WorldNotesEdit, existing: readonly string[]): string[] | null {
    if (edit.lines.length === 0) {
      this.report(edit, 'empty-body');
      return null;
    }

    const known = new Set(existing.map(normalizeWorldNotesLine));
    const lines: string[] = [];
    let pinned = 0;

    for (const line of edit.lines) {
      const normalized = normalizeWorldNotesLine(line);
      if (normalized.length === 0) continue;
      if (this.context.pinnedLines.has(normalized)) {
        pinned += 1;
        continue;
      }
      if (known.has(normalized)) continue;
      known.add(normalized);
      lines.push(line);
    }

    if (pinned > 0) this.report(edit, 'pinned-restated');
    return lines.length === 0 ? null : lines;
  }

  private applyToLines(edit: WorldNotesEdit, lines: string[], removeWhole: () => boolean): boolean {
    const { document } = this.context;

    switch (edit.kind) {
      case 'add': {
        const added = this.writableLines(edit, lines);
        if (added === null) return false;
        insertLines(document, lines, added);
        return true;
      }
      case 'set': {
        const next = this.writableLines(edit, []);
        if (next === null) return false;
        const current = lines.filter((line) => !isBlankWorldNotesLine(line)).map(worldNotesLineText);
        if (current.length === next.length && current.every((line, index) => line === next[index])) return false;
        replaceAllLines(document, lines, next);
        return true;
      }
      case 'replace':
        return this.replaceLines(edit, lines);
      case 'remove':
        return edit.lines.length === 0 ? removeWhole() : this.removeLines(edit, lines);
    }
  }

  private replaceLines(edit: WorldNotesEdit, lines: string[]): boolean {
    if (edit.replacements.length === 0) {
      this.report(edit, 'empty-body');
      return false;
    }

    let changed = false;
    for (const replacement of edit.replacements) {
      const found = findLine(lines, replacement.from);
      if (found.kind !== 'found') {
        this.report(edit, found.kind === 'ambiguous' ? 'ambiguous-target' : 'line-not-found');
        continue;
      }
      if (replacement.to.length === 0) {
        lines.splice(found.value, 1);
      } else {
        lines[found.value] = withLineEnding(this.context.document, replacement.to);
      }
      changed = true;
    }
    return changed;
  }

  private removeLines(edit: WorldNotesEdit, lines: string[]): boolean {
    let changed = false;
    for (const line of edit.lines) {
      const found = findLine(lines, line);
      if (found.kind !== 'found') {
        this.report(edit, found.kind === 'ambiguous' ? 'ambiguous-target' : 'line-not-found');
        continue;
      }
      lines.splice(found.value, 1);
      changed = true;
    }
    return changed;
  }

  private removeSubsection(block: WorldNotesBlock, subsection: WorldNotesSubsection): boolean {
    const index = block.subsections.indexOf(subsection);
    const trailing = takeTrailingBlank(subsection.lines);
    block.subsections.splice(index, 1);
    keepSeparator(index === 0 ? block.lines : block.subsections[index - 1]!.lines, trailing);
    return true;
  }

  private removeBlock(edit: WorldNotesEdit, block: WorldNotesBlock): boolean {
    if (block.key !== null) {
      this.report(edit, 'whole-section-refused');
      return false;
    }

    const { blocks } = this.context.document;
    const index = blocks.indexOf(block);
    const trailing = takeTrailingBlank(lastLinesOf(block));
    blocks.splice(index, 1);
    const previous = blocks[index - 1];
    if (previous) keepSeparator(lastLinesOf(previous), trailing);
    return true;
  }
}

function cloneBlocks(blocks: readonly WorldNotesBlock[]): WorldNotesBlock[] {
  return blocks.map((block) => ({
    ...block,
    lines: [...block.lines],
    subsections: block.subsections.map((subsection) => ({ ...subsection, lines: [...subsection.lines] })),
  }));
}
