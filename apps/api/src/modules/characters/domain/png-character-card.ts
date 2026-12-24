import { type CharacterCardData, CharacterCardPayloadSchema } from './character-card-payload-schema.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export class InvalidCharacterCardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidCharacterCardError';
  }
}

interface PngTextChunk {
  keyword: string;
  text: string;
}

interface PngChunkSpan {
  end: number;
  length: number;
  start: number;
  type: string;
}

function readChunkSpans(buffer: Buffer): PngChunkSpan[] {
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new InvalidCharacterCardError('Файл не является корректным PNG.');
  }

  const spans: PngChunkSpan[] = [];
  let offset = 8;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) break;
    const totalEnd = dataEnd + 4;
    spans.push({ end: totalEnd, length, start: offset, type });
    offset = totalEnd;
    if (type === 'IEND') break;
  }

  return spans;
}

function readTextChunks(buffer: Buffer): PngTextChunk[] {
  const spans = readChunkSpans(buffer);
  const chunks: PngTextChunk[] = [];

  for (const span of spans) {
    const dataStart = span.start + 8;
    const data = buffer.subarray(dataStart, dataStart + span.length);

    if (span.type === 'tEXt') {
      const nullIndex = data.indexOf(0);
      if (nullIndex > 0) {
        const keyword = data.subarray(0, nullIndex).toString('latin1');
        const text = data.subarray(nullIndex + 1).toString('latin1');
        chunks.push({ keyword, text });
      }
    } else if (span.type === 'iTXt') {
      const nullIndex = data.indexOf(0);
      if (nullIndex > 0) {
        const keyword = data.subarray(0, nullIndex).toString('latin1');
        const compressionFlag = data[nullIndex + 1] ?? 0;
        if (compressionFlag === 0) {
          const languageTagStart = nullIndex + 3;
          const languageTagEnd = data.indexOf(0, languageTagStart);
          const translatedKeywordStart = languageTagEnd >= 0 ? languageTagEnd + 1 : languageTagStart;
          const translatedKeywordEnd = data.indexOf(0, translatedKeywordStart);
          const textStart = translatedKeywordEnd >= 0 ? translatedKeywordEnd + 1 : translatedKeywordStart;
          const text = data.subarray(textStart).toString('utf8');
          chunks.push({ keyword, text });
        }
      }
    } else if (span.type === 'IEND') {
      break;
    }
  }

  return chunks;
}

export interface PngCharacterCard {
  description: string;
  exampleDialogue: string;
  firstMessage: string;
  name: string;
  personality: string;
  scenario: string;
  systemPrompt: string;
  tags: string[];
}

function cardTagsOf(tags: readonly unknown[]): string[] {
  return tags
    .filter((tag) => typeof tag === 'string')
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
}

function parseCardData(text: string): CharacterCardData {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(text, 'base64').toString('utf8'));
  } catch {
    throw new InvalidCharacterCardError('Данные карточки персонажа повреждены: это не JSON.');
  }

  const payload = CharacterCardPayloadSchema.safeParse(decoded);
  if (!payload.success) {
    throw new InvalidCharacterCardError('В карточке нет данных персонажа.');
  }
  return payload.data.data ?? payload.data;
}

function textChunkKeywordOf(buffer: Buffer, span: PngChunkSpan): string | null {
  if (span.type !== 'tEXt' && span.type !== 'iTXt') return null;
  const dataStart = span.start + 8;
  const data = buffer.subarray(dataStart, dataStart + span.length);
  const nullIndex = data.indexOf(0);
  if (nullIndex <= 0) return null;
  return data.subarray(0, nullIndex).toString('latin1');
}

function isCharacterCardKeyword(keyword: string | null): boolean {
  return keyword === 'chara' || keyword === 'ccv3';
}

export function pngCarriesCharacterCard(png: Buffer): boolean {
  let spans: PngChunkSpan[];
  try {
    spans = readChunkSpans(png);
  } catch (error) {
    if (error instanceof InvalidCharacterCardError) return false;
    throw error;
  }
  return spans.some((span) => isCharacterCardKeyword(textChunkKeywordOf(png, span)));
}

export function stripPngCharacterCardChunks(png: Buffer): Buffer {
  const spans = readChunkSpans(png);
  const dropped = spans.filter((span) => isCharacterCardKeyword(textChunkKeywordOf(png, span)));
  if (dropped.length === 0) return png;

  const parts: Buffer[] = [];
  let cursor = 0;
  for (const span of dropped) {
    parts.push(png.subarray(cursor, span.start));
    cursor = span.end;
  }
  parts.push(png.subarray(cursor));
  return Buffer.concat(parts);
}

export function readPngCharacterCard(png: Buffer): PngCharacterCard {
  const chunks = readTextChunks(png);
  const candidate =
    chunks.find((chunk) => chunk.keyword === 'ccv3') ?? chunks.find((chunk) => chunk.keyword === 'chara');
  if (!candidate) {
    throw new InvalidCharacterCardError('В PNG нет карточки персонажа SillyTavern: не найден блок chara или ccv3.');
  }

  const data = parseCardData(candidate.text);
  return {
    description: data.description ?? '',
    exampleDialogue: data.mes_example ?? data.example_dialogue ?? '',
    firstMessage: data.first_mes ?? data.first_message ?? '',
    name: data.name?.trim() || 'Импортированный персонаж',
    personality: data.personality ?? '',
    scenario: data.scenario ?? '',
    systemPrompt: data.system_prompt ?? '',
    tags: cardTagsOf(data.tags ?? []),
  };
}
