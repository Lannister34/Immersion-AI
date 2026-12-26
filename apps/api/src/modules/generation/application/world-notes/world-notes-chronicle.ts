import type { ChatMessageDto, ChatWorldNotesDto } from '@immersion/contracts/chats';

type ChronicleSourceMessage = Pick<ChatMessageDto, 'attachments' | 'content' | 'id' | 'role'>;

interface PlacedMessage {
  readonly index: number;
  readonly message: ChronicleSourceMessage;
  readonly trimmed: boolean;
}

export type WorldNotesChronicleRange = NonNullable<ChatWorldNotesDto['chronicle']>;

export interface WorldNotesChronicleSpeakers {
  readonly assistant: string;
  readonly user: string;
}

export interface WorldNotesChronicleMessage {
  readonly index: number;
  readonly text: string;
}

export interface WorldNotesChronicleSelection {
  readonly pending: readonly WorldNotesChronicleMessage[];
  readonly range: WorldNotesChronicleRange;
  readonly side: 'above' | 'below';
}

export interface SelectWorldNotesChronicleInput {
  readonly chronicle: WorldNotesChronicleRange | null;
  readonly messages: readonly ChronicleSourceMessage[];
  readonly speakers: WorldNotesChronicleSpeakers;
  readonly trimmedMessageIds: ReadonlySet<string>;
}

export interface WorldNotesChronicleBlock {
  readonly range: WorldNotesChronicleRange;
  readonly text: string;
}

function speakerOf(message: ChronicleSourceMessage, speakers: WorldNotesChronicleSpeakers): string {
  if (message.role === 'user') return speakers.user;
  return message.role === 'assistant' ? speakers.assistant : 'System';
}

function chronicleText(message: ChronicleSourceMessage, speakers: WorldNotesChronicleSpeakers): string {
  const content = message.content.trim();
  const image = message.attachments.length > 0 ? '[image]' : '';
  return `${speakerOf(message, speakers)}: ${[content, image].filter((part) => part.length > 0).join(' ')}`;
}

function trimmedEnd(placed: readonly PlacedMessage[]): number {
  return placed.findLastIndex((entry) => entry.trimmed) + 1;
}

function resolveRange(
  chronicle: WorldNotesChronicleRange | null,
  placed: readonly PlacedMessage[],
): WorldNotesChronicleRange {
  if (chronicle === null) {
    const first = placed.findIndex((entry) => entry.trimmed);
    return first === -1 ? { from: 0, to: 0 } : { from: first, to: trimmedEnd(placed) };
  }

  const to = Math.min(chronicle.to, placed.length);
  return { from: Math.min(chronicle.from, to), to };
}

function nearestTrimmedBelow(placed: readonly PlacedMessage[], from: number): PlacedMessage[] {
  const before = placed.slice(0, from);
  return before.slice(before.findLastIndex((entry) => !entry.trimmed) + 1).reverse();
}

function pendingMessages(
  range: WorldNotesChronicleRange,
  placed: readonly PlacedMessage[],
): { entries: PlacedMessage[]; side: 'above' | 'below' } {
  if (range.from === range.to) {
    return { entries: placed.filter((entry) => entry.trimmed), side: 'above' };
  }

  const below = nearestTrimmedBelow(placed, range.from);
  if (below.length > 0) {
    return { entries: below, side: 'below' };
  }

  return { entries: placed.slice(range.to, trimmedEnd(placed)), side: 'above' };
}

export function selectWorldNotesChronicle({
  chronicle,
  messages,
  speakers,
  trimmedMessageIds,
}: SelectWorldNotesChronicleInput): WorldNotesChronicleSelection {
  const placed = messages.map((message, index) => ({ index, message, trimmed: trimmedMessageIds.has(message.id) }));
  const range = resolveRange(chronicle, placed);
  const { entries, side } = pendingMessages(range, placed);

  return {
    pending: entries.map(({ index, message }) => ({ index, text: chronicleText(message, speakers) })),
    range,
    side,
  };
}

function rangeAfter(
  selection: WorldNotesChronicleSelection,
  included: readonly WorldNotesChronicleMessage[],
): WorldNotesChronicleRange {
  const indexes = included.map((message) => message.index);
  const lowest = Math.min(...indexes);
  const highest = Math.max(...indexes);
  const { range } = selection;

  if (range.from === range.to) return { from: lowest, to: highest + 1 };
  return selection.side === 'below' ? { from: lowest, to: range.to } : { from: range.from, to: highest + 1 };
}

export function fitWorldNotesChronicle(
  selection: WorldNotesChronicleSelection,
  tokenCounts: readonly number[],
  tokenBudget: number,
): WorldNotesChronicleBlock | null {
  const { pending } = selection;
  const [first, ...later] = pending;
  if (first === undefined) {
    return null;
  }

  const firstTokens = Math.max(1, tokenCounts[0] ?? 1);
  if (firstTokens > tokenBudget) {
    const keptLength = Math.max(1, Math.floor((first.text.length * tokenBudget) / firstTokens));
    return { range: rangeAfter(selection, [first]), text: `${first.text.slice(0, keptLength)}…` };
  }

  const included = [first];
  let used = firstTokens;
  for (const [offset, message] of later.entries()) {
    const tokens = Math.max(1, tokenCounts[offset + 1] ?? 1);
    if (used + tokens > tokenBudget) break;
    used += tokens;
    included.push(message);
  }

  return {
    range: rangeAfter(selection, included),
    text: [...included]
      .sort((left, right) => left.index - right.index)
      .map((message) => message.text)
      .join('\n\n'),
  };
}

export function chronicleToRecord(
  range: WorldNotesChronicleRange,
  block: WorldNotesChronicleBlock | null,
  chronicleWritten: boolean,
): WorldNotesChronicleRange {
  return block !== null && chronicleWritten ? block.range : range;
}
