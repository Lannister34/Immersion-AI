import type { WorldNotesEdit, WorldNotesEditKind } from './world-notes-edit.js';
import { WorldNotesEditCollector, type WorldNotesParseIssue } from './world-notes-edit-collector.js';

export const WORLD_NOTES_NO_CHANGES = 'NO_CHANGES';

export type WorldNotesModelOutput =
  | { readonly kind: 'edits'; readonly edits: WorldNotesEdit[]; readonly issues: WorldNotesParseIssue[] }
  | { readonly kind: 'empty' }
  | { readonly kind: 'unchanged' };

const COMMANDS: Readonly<Record<string, WorldNotesEditKind>> = {
  ADD: 'add',
  REMOVE: 'remove',
  REPLACE: 'replace',
  SET: 'set',
  ДОБАВИТЬ: 'add',
  ЗАДАТЬ: 'set',
  ЗАМЕНИТЬ: 'replace',
  УДАЛИТЬ: 'remove',
};

const COMMAND_LINE =
  /^[\s>*•\-–]*(?:\d+[.)]\s*)?(?:#+\s*)?[*_`]*\s*(ADD|SET|REPLACE|REMOVE|ДОБАВИТЬ|ЗАДАТЬ|ЗАМЕНИТЬ|УДАЛИТЬ)[*_`]*(?:\s*:\s*|\s+|$)(.*)$/u;
const FENCE_LINE = /^\s*(?:```|~~~)/u;
const NO_CHANGES_LINE = /^[\s"'`*[(]*NO[_ ]CHANGES[\s"'`*.!\])]*$/iu;
const SECTION_LINE = /^\s*##(?!#)\s*(.*?)[\s#]*$/u;
const SUBSECTION_LINE = /^\s*###(?!#)\s*(.*?)[\s#]*$/u;

function contentLines(content: string): string[] {
  return content
    .split(/\r?\n/u)
    .filter((line) => !FENCE_LINE.test(line))
    .filter((line) => line.trim().length > 0);
}

function parseCommands(lines: readonly string[], implicitKind: WorldNotesEditKind | null): WorldNotesEditCollector {
  const collector = new WorldNotesEditCollector();
  let strayLines = 0;

  for (const raw of lines) {
    const command = implicitKind === null ? COMMAND_LINE.exec(raw) : null;
    if (command) {
      collector.start(COMMANDS[command[1] ?? ''] ?? 'add', command[2] ?? '');
      continue;
    }

    if (NO_CHANGES_LINE.test(raw)) continue;

    const subsection = SUBSECTION_LINE.exec(raw);
    const section = subsection ? null : SECTION_LINE.exec(raw);

    if (!collector.hasCurrent && implicitKind !== null && section) {
      collector.start(implicitKind, section[1] ?? '');
      continue;
    }

    if (!collector.hasCurrent) {
      strayLines += 1;
      continue;
    }

    if (section) {
      collector.switchTarget(section[1] ?? '', null);
    } else if (subsection) {
      collector.switchTarget(null, subsection[1] ?? '');
    } else {
      collector.addLine(raw);
    }
  }

  if (strayLines > 0) {
    collector.report('stray-text', strayLines);
  }

  return collector;
}

export function parseWorldNotesModelOutput(content: string): WorldNotesModelOutput {
  const lines = contentLines(content);

  if (lines.length === 0) {
    return { kind: 'empty' };
  }

  const hasCommands = lines.some((line) => COMMAND_LINE.test(line));

  if (!hasCommands && lines.some((line) => NO_CHANGES_LINE.test(line))) {
    return { kind: 'unchanged' };
  }

  const collector = parseCommands(lines, hasCommands ? null : 'add');

  if (!hasCommands) {
    collector.report(collector.editCount === 0 ? 'no-commands' : 'headings-without-commands');
  }

  return { ...collector.result(), kind: 'edits' };
}
