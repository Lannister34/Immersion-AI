import type {
  WorldNotesEdit,
  WorldNotesEditKind,
  WorldNotesEditTarget,
  WorldNotesLineReplacement,
} from './world-notes-edit.js';

export type WorldNotesParseIssueReason =
  | 'headings-without-commands'
  | 'missing-target'
  | 'no-commands'
  | 'stray-text'
  | 'unpaired-replace';

export interface WorldNotesParseIssue {
  readonly count: number;
  readonly reason: WorldNotesParseIssueReason;
}

const ARROW_LINE = /^\s*(?:=>|->|→)\s?(.*)$/u;
const INLINE_ARROWS = [/\s=>\s/u, /\s->\s/u, /\s→\s/u];
const EXTRA_HEADING_MARKS = /^#+\s*/u;
const TARGET_DECORATION = /^[\s*_`"'«»#[]+|[\s*_`"'«»:.\]]+$/gu;
const MAX_LINE_LENGTH = 1_000;

interface MutableEdit {
  kind: WorldNotesEditKind;
  lines: string[];
  pendingFrom: string | null;
  pendingInline: WorldNotesLineReplacement | null;
  replacements: WorldNotesLineReplacement[];
  target: WorldNotesEditTarget;
}

function cleanTargetPart(value: string): string {
  return value.replace(TARGET_DECORATION, '').replace(/\s+/gu, ' ').trim();
}

function parseTarget(value: string): WorldNotesEditTarget | null {
  const slash = value.indexOf('/');
  const section = cleanTargetPart(slash === -1 ? value : value.slice(0, slash));
  const name = slash === -1 ? '' : cleanTargetPart(value.slice(slash + 1));

  if (section.length === 0) {
    return null;
  }

  return { name: name.length > 0 ? name : null, section };
}

function isControlCharacter(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return (code < 0x20 && character !== '\t') || code === 0x7f;
}

function withoutControlCharacters(raw: string): string {
  return [...raw].filter((character) => !isControlCharacter(character)).join('');
}

function cleanContentLine(raw: string): string {
  const cleaned = withoutControlCharacters(raw).trimEnd().replace(EXTRA_HEADING_MARKS, '');
  return cleaned.length > MAX_LINE_LENGTH ? `${cleaned.slice(0, MAX_LINE_LENGTH)}…` : cleaned;
}

function inlineReplacement(raw: string): WorldNotesLineReplacement | null {
  for (const arrow of INLINE_ARROWS) {
    const found = arrow.exec(raw);
    if (found) {
      return {
        from: cleanContentLine(raw.slice(0, found.index)).trim(),
        to: cleanContentLine(raw.slice(found.index + found[0].length)).trim(),
      };
    }
  }
  return null;
}

function isHeaderOnly(edit: MutableEdit): boolean {
  return edit.lines.length === 0 && edit.replacements.length === 0 && edit.pendingFrom === null;
}

export class WorldNotesEditCollector {
  private readonly edits: MutableEdit[] = [];
  private readonly issues = new Map<WorldNotesParseIssueReason, number>();
  private current: MutableEdit | null = null;

  report(reason: WorldNotesParseIssueReason, count = 1): void {
    this.issues.set(reason, (this.issues.get(reason) ?? 0) + count);
  }

  get editCount(): number {
    return this.edits.length;
  }

  get hasCurrent(): boolean {
    return this.current !== null;
  }

  start(kind: WorldNotesEditKind, rawTarget: string): void {
    this.begin(kind, parseTarget(rawTarget));
  }

  switchTarget(section: string | null, name: string | null): void {
    const current = this.current;
    if (current === null) return;
    const target = parseTarget(section ?? current.target.section);
    if (target === null) return;
    if (isHeaderOnly(current)) {
      this.edits.pop();
    }
    this.begin(current.kind, name === null ? target : { name: cleanTargetPart(name) || null, section: target.section });
  }

  addLine(raw: string): void {
    const current = this.current;
    if (current === null) return;

    if (current.kind !== 'replace') {
      const line = cleanContentLine(raw);
      if (line.trim().length > 0) current.lines.push(line);
      return;
    }

    const arrow = ARROW_LINE.exec(raw);
    if (arrow) {
      if (current.pendingFrom === null) {
        this.report('unpaired-replace');
        return;
      }
      current.replacements.push({ from: current.pendingFrom, to: cleanContentLine(arrow[1] ?? '').trim() });
      current.pendingFrom = null;
      current.pendingInline = null;
      return;
    }

    this.settlePending(current);
    current.pendingFrom = cleanContentLine(raw).trim();
    current.pendingInline = inlineReplacement(raw);
  }

  result(): { edits: WorldNotesEdit[]; issues: WorldNotesParseIssue[] } {
    this.close();
    return {
      edits: this.edits.map(({ kind, lines, replacements, target }) => ({ kind, lines, replacements, target })),
      issues: [...this.issues].map(([reason, count]) => ({ count, reason })),
    };
  }

  private begin(kind: WorldNotesEditKind, target: WorldNotesEditTarget | null): void {
    this.close();
    if (target === null) {
      this.report('missing-target');
      this.current = null;
      return;
    }
    this.current = { kind, lines: [], pendingFrom: null, pendingInline: null, replacements: [], target };
    this.edits.push(this.current);
  }

  private settlePending(edit: MutableEdit): void {
    if (edit.pendingFrom === null) return;
    if (edit.pendingInline === null) {
      this.report('unpaired-replace');
    } else {
      edit.replacements.push(edit.pendingInline);
    }
    edit.pendingFrom = null;
    edit.pendingInline = null;
  }

  private close(): void {
    if (this.current !== null) this.settlePending(this.current);
  }
}
