import {
  isEmptyWorldNotesBlock,
  parseWorldNotesDocument,
  type WorldNotesBlock,
  worldNotesBlockId,
  worldNotesBlockLength,
  worldNotesBlockLines,
  worldNotesLineText,
} from './world-notes-document.js';
import { WORLD_NOTES_SIZE_CAP, worldNotesSectionSpec } from './world-notes-sections.js';

export interface WorldNotesCompressionTarget {
  readonly blockId: string;
  readonly length: number;
  readonly limit: number;
  readonly title: string;
}

export interface WorldNotesCompressionPlan {
  readonly instruction: string;
  readonly targets: readonly WorldNotesCompressionTarget[];
}

function limitOf(block: WorldNotesBlock, length: number): number {
  return block.key === null ? Math.floor(length / 2) : worldNotesSectionSpec(block.key).budget;
}

function priorityOf(block: WorldNotesBlock): number {
  if (block.key === 'chronicle') return 0;
  return block.key === null ? 1 : 2;
}

type CompressionCandidate = { block: WorldNotesBlock; target: WorldNotesCompressionTarget };

function compressionCandidates(text: string): CompressionCandidate[] {
  return parseWorldNotesDocument(text)
    .blocks.filter((block) => !isEmptyWorldNotesBlock(block))
    .map((block) => {
      const length = worldNotesBlockLength(block);
      return {
        block,
        target: { blockId: worldNotesBlockId(block), length, limit: limitOf(block, length), title: block.title },
      };
    });
}

function overBudget(candidates: readonly CompressionCandidate[]): CompressionCandidate[] {
  return candidates
    .filter(({ target }) => target.length > target.limit)
    .sort(
      (left, right) =>
        priorityOf(left.block) - priorityOf(right.block) ||
        right.target.length - right.target.limit - (left.target.length - left.target.limit),
    );
}

function withinBudgetFallback(candidates: readonly CompressionCandidate[], excess: number): CompressionCandidate[] {
  const chronicle = candidates.find(({ block }) => block.key === 'chronicle');
  const longest = [...candidates].sort((left, right) => right.target.length - left.target.length)[0];
  const chosen = chronicle && chronicle.target.length > excess ? chronicle : longest;
  if (chosen === undefined) return [];
  return [{ ...chosen, target: { ...chosen.target, limit: Math.max(0, chosen.target.length - excess) } }];
}

function compressionTargets(text: string): CompressionCandidate[] {
  const candidates = compressionCandidates(text);
  const selected = overBudget(candidates);
  return selected.length > 0 ? selected : withinBudgetFallback(candidates, text.length - WORLD_NOTES_SIZE_CAP);
}

function originNote(block: WorldNotesBlock): string {
  if (block.heading === null) return ', the text before the first heading, from an older layout';
  return block.key === null ? ', from an older layout' : '';
}

function describeBlock(block: WorldNotesBlock, target: WorldNotesCompressionTarget): string {
  const body = worldNotesBlockLines(block)
    .slice(block.heading === null ? 0 : 1)
    .map(worldNotesLineText)
    .join('\n')
    .trim();

  return `## ${target.title} (at most ${target.limit} characters, now ${target.length}${originNote(block)})\n${body}`;
}

export function planWorldNotesCompression(text: string): WorldNotesCompressionPlan | null {
  if (text.length <= WORLD_NOTES_SIZE_CAP) {
    return null;
  }

  const selected = compressionTargets(text);
  if (selected.length === 0) {
    return null;
  }

  const instruction = [
    [
      '[OOC: Pause the story. You are the note keeper of this roleplay now, not the narrator.',
      `The world notes are ${text.length} characters long, over their limit of ${WORLD_NOTES_SIZE_CAP}.`,
      'Shorten each section below to at most the number of characters given: merge lines and drop minor',
      'or repeated details, but keep every name, every secret and every open thread.',
      'In Хроника, condense the oldest events the most.',
      'Keep the language of the notes and the section names exactly as given.',
      'Answer only with commands. For each section write the line SET <section> followed by its new lines;',
      'for a section with ### subsections write SET <section> / <name> followed by its new lines, once for',
      'each subsection. A section from an older layout may be dropped with the line REMOVE <section>.]',
    ].join(' '),
    ...selected.map(({ block, target }) => describeBlock(block, target)),
  ].join('\n\n');

  return { instruction, targets: selected.map(({ target }) => target) };
}
