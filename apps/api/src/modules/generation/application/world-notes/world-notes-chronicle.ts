import type { ChatMessageDto, ChatWorldNotesDto } from '@immersion/contracts/chats';

type ChronicleSourceMessage = Pick<ChatMessageDto, 'attachments' | 'content' | 'id' | 'role'>;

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

function resolveRange(
  chronicle: WorldNotesChronicleRange | null,
  trimmedIndexes: readonly number[],
  messageCount: number,
): WorldNotesChronicleRange {
  if (chronicle === null) {
    const first = trimmedIndexes[0];
    return first === undefined ? { from: 0, to: 0 } : { from: first, to: trimmedIndexes.at(-1)! + 1 };
  }

  const to = Math.min(chronicle.to, messageCount);
  return { from: Math.min(chronicle.from, to), to };
}

function runBelow(trimmed: ReadonlySet<number>, from: number): number[] {
  const run: number[] = [];
  for (let index = from - 1; index >= 0 && trimmed.has(index); index -= 1) run.push(index);
  return run;
}

function pendingIndexes(
  range: WorldNotesChronicleRange,
  trimmedIndexes: readonly number[],
): { indexes: number[]; side: 'above' | 'below' } {
  if (range.from === range.to) {
    return { indexes: [...trimmedIndexes], side: 'above' };
  }

  const below = runBelow(new Set(trimmedIndexes), range.from);
  if (below.length > 0) {
    return { indexes: below, side: 'below' };
  }

  const last = trimmedIndexes.at(-1);
  const above =
    last === undefined
      ? []
      : Array.from({ length: Math.max(0, last + 1 - range.to) }, (_, offset) => range.to + offset);
  return { indexes: above, side: 'above' };
}

export function selectWorldNotesChronicle({
  chronicle,
  messages,
  speakers,
  trimmedMessageIds,
}: SelectWorldNotesChronicleInput): WorldNotesChronicleSelection {
  const trimmedIndexes = messages.flatMap((message, index) => (trimmedMessageIds.has(message.id) ? [index] : []));
  const range = resolveRange(chronicle, trimmedIndexes, messages.length);
  const { indexes, side } = pendingIndexes(range, trimmedIndexes);

  return {
    pending: indexes.map((index) => ({ index, text: chronicleText(messages[index]!, speakers) })),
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
  const first = pending[0];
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
  for (let position = 1; position < pending.length; position += 1) {
    const tokens = Math.max(1, tokenCounts[position] ?? 1);
    if (used + tokens > tokenBudget) break;
    used += tokens;
    included.push(pending[position]!);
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
