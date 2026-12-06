export type WorldNotesEditKind = 'add' | 'remove' | 'replace' | 'set';

export interface WorldNotesEditTarget {
  readonly name: string | null;
  readonly section: string;
}

export interface WorldNotesLineReplacement {
  readonly from: string;
  readonly to: string;
}

export interface WorldNotesEdit {
  readonly kind: WorldNotesEditKind;
  readonly lines: string[];
  readonly replacements: WorldNotesLineReplacement[];
  readonly target: WorldNotesEditTarget;
}
