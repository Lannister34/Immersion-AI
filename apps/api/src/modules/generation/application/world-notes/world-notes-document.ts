import {
  isWorldNotesLooseTextTitle,
  normalizeWorldNotesKey,
  WORLD_NOTES_LOOSE_TEXT_TITLE,
  type WorldNotesSectionKey,
  worldNotesSectionKeyOf,
} from './world-notes-sections.js';

export interface WorldNotesSubsection {
  heading: string;
  lines: string[];
  name: string;
}

export interface WorldNotesBlock {
  heading: string | null;
  key: WorldNotesSectionKey | null;
  lines: string[];
  subsections: WorldNotesSubsection[];
  title: string;
}

export interface WorldNotesDocument {
  blocks: WorldNotesBlock[];
  crlf: boolean;
}

const SECTION_HEADING = /^##(?!#)[ \t]*(.*?)[ \t#]*\r?$/u;
const SUBSECTION_HEADING = /^###(?!#)[ \t]*(.*?)[ \t#]*\r?$/u;
const LIST_MARKER = /^(?:[-*•–—+]|\d+[.)])\s+/u;

export function worldNotesLineText(raw: string): string {
  return raw.endsWith('\r') ? raw.slice(0, -1) : raw;
}

export function isBlankWorldNotesLine(raw: string): boolean {
  return raw.trim().length === 0;
}

export function normalizeWorldNotesLine(raw: string): string {
  return normalizeWorldNotesKey(worldNotesLineText(raw).trim().replace(LIST_MARKER, ''));
}

function headingTitle(pattern: RegExp, raw: string): string | null {
  const title = pattern.exec(raw)?.[1]?.trim();
  return title === undefined || title.length === 0 ? null : title;
}

function sectionBlock(heading: string, title: string): WorldNotesBlock {
  return {
    heading,
    key: isWorldNotesLooseTextTitle(title) ? null : worldNotesSectionKeyOf(title),
    lines: [],
    subsections: [],
    title,
  };
}

export function parseWorldNotesDocument(text: string): WorldNotesDocument {
  const document: WorldNotesDocument = { blocks: [], crlf: text.includes('\r\n') };

  if (text.length === 0) {
    return document;
  }

  let block: WorldNotesBlock | null = null;
  let subsection: WorldNotesSubsection | null = null;

  for (const raw of text.split('\n')) {
    const sectionTitle = headingTitle(SECTION_HEADING, raw);

    if (sectionTitle !== null) {
      block = sectionBlock(raw, sectionTitle);
      subsection = null;
      document.blocks.push(block);
      continue;
    }

    if (block === null) {
      block = { heading: null, key: null, lines: [], subsections: [], title: WORLD_NOTES_LOOSE_TEXT_TITLE };
      document.blocks.push(block);
    }

    const subsectionName = block.heading === null ? null : headingTitle(SUBSECTION_HEADING, raw);

    if (subsectionName !== null) {
      subsection = { heading: raw, lines: [], name: subsectionName };
      block.subsections.push(subsection);
      continue;
    }

    (subsection ?? block).lines.push(raw);
  }

  return document;
}

export function worldNotesBlockLines(block: WorldNotesBlock): string[] {
  return [
    ...(block.heading === null ? [] : [block.heading]),
    ...block.lines,
    ...block.subsections.flatMap((subsection) => [subsection.heading, ...subsection.lines]),
  ];
}

export function renderWorldNotesDocument(document: WorldNotesDocument): string {
  const text = document.blocks.flatMap(worldNotesBlockLines).join('\n');
  return text.trim().length === 0 ? '' : text;
}

export function worldNotesBlockLength(block: WorldNotesBlock): number {
  return worldNotesBlockLines(block).join('\n').length;
}

export function isEmptyWorldNotesBlock(block: WorldNotesBlock): boolean {
  return block.subsections.length === 0 && block.lines.every(isBlankWorldNotesLine);
}

export function hasWorldNotesContent(text: string): boolean {
  return parseWorldNotesDocument(text).blocks.some(
    (block) =>
      !block.lines.every(isBlankWorldNotesLine) ||
      block.subsections.some((subsection) => !subsection.lines.every(isBlankWorldNotesLine)),
  );
}

export function worldNotesBlockId(block: WorldNotesBlock): string {
  if (block.heading === null) {
    return 'loose';
  }

  return block.key ?? `title:${normalizeWorldNotesKey(block.title)}`;
}
