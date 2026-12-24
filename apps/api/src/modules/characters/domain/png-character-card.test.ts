import zlib from 'node:zlib';

import { describe, expect, it } from 'vitest';

import {
  buildCharacterCardPng,
  type CharacterCardKeyword,
  type CharacterCardPngOptions,
} from '../../../test-support/character-card-png.js';
import { buildPng, type PngTextChunk } from '../../../test-support/png-image.js';
import {
  InvalidCharacterCardError,
  pngCarriesCharacterCard,
  readPngCharacterCard,
  stripPngCharacterCardChunks,
} from './png-character-card.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const UNCOMPRESSED = 0;
const COMPRESSED = 1;
const DEFLATE_METHOD = 0;
const IEND_CHUNK_BYTES = 12;

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const unverifiedCrc = Buffer.alloc(4);

  return Buffer.concat([length, Buffer.from(type, 'ascii'), data, unverifiedCrc]);
}

interface InternationalTextChunk {
  readonly compressionFlag?: typeof COMPRESSED | typeof UNCOMPRESSED;
  readonly keyword?: string;
  readonly languageTag?: string;
  readonly text: Buffer;
  readonly translatedKeyword?: string;
}

function internationalTextChunk({
  compressionFlag = UNCOMPRESSED,
  keyword = 'chara',
  languageTag = '',
  text,
  translatedKeyword = '',
}: InternationalTextChunk): Buffer {
  return pngChunk(
    'iTXt',
    Buffer.concat([
      Buffer.from(keyword, 'latin1'),
      Buffer.from([0, compressionFlag, DEFLATE_METHOD]),
      Buffer.from(languageTag, 'ascii'),
      Buffer.from([0]),
      Buffer.from(translatedKeyword, 'utf8'),
      Buffer.from([0]),
      text,
    ]),
  );
}

function pngWith(...chunks: Buffer[]): Buffer {
  return Buffer.concat([PNG_SIGNATURE, ...chunks, pngChunk('IEND', Buffer.alloc(0))]);
}

const CARD = {
  spec: 'chara_card_v2',
  data: { name: 'Эмбер 🐉', first_mes: 'Привет, ты тоже пришёл за светлячками?', tags: ['ru'] },
};

const CARD_BASE64 = Buffer.from(JSON.stringify(CARD), 'utf8').toString('base64');

const NO_CARD_CHUNK = 'В PNG нет карточки персонажа SillyTavern: не найден блок chara или ccv3.';
const NOT_JSON = 'Данные карточки персонажа повреждены: это не JSON.';
const NO_CARD_DATA = 'В карточке нет данных персонажа.';

const ENCODINGS: readonly Required<CharacterCardPngOptions>[] = [
  { keyword: 'chara', chunkType: 'tEXt' },
  { keyword: 'chara', chunkType: 'iTXt' },
  { keyword: 'ccv3', chunkType: 'tEXt' },
  { keyword: 'ccv3', chunkType: 'iTXt' },
];

function cardChunk(keyword: CharacterCardKeyword, card: unknown): PngTextChunk {
  return { chunkType: 'tEXt', keyword, text: Buffer.from(JSON.stringify(card), 'utf8').toString('base64') };
}

function refusalOf(png: Buffer): unknown {
  try {
    return readPngCharacterCard(png);
  } catch (error) {
    return error;
  }
}

describe('readPngCharacterCard', () => {
  it.each(ENCODINGS)('reads back a card the test builder stores under $keyword in a $chunkType chunk', (options) => {
    const png = buildCharacterCardPng(CARD, options);

    expect(pngCarriesCharacterCard(png)).toBe(true);
    expect(readPngCharacterCard(png)).toMatchObject({
      firstMessage: 'Привет, ты тоже пришёл за светлячками?',
      name: 'Эмбер 🐉',
      tags: ['ru'],
    });
  });

  it('reads a V2 card from a tEXt chara chunk', () => {
    const png = buildCharacterCardPng({
      spec: 'chara_card_v2',
      spec_version: '2.0',
      name: 'Имя вне data',
      data: {
        character_version: '1.0',
        description: 'Дракон.',
        extensions: { depth_prompt: { depth: 4 } },
        first_mes: '',
        first_message: 'Не читается: first_mes задан.',
        mes_example: '<START>',
        name: '  Эмбер  ',
        personality: 'Мягкий.',
        scenario: 'Поляна.',
        system_prompt: 'Пиши тепло.',
        tags: [' ru ', '', 7, null, 'дракон'],
      },
    });

    expect(readPngCharacterCard(png)).toEqual({
      description: 'Дракон.',
      exampleDialogue: '<START>',
      firstMessage: '',
      name: 'Эмбер',
      personality: 'Мягкий.',
      scenario: 'Поляна.',
      systemPrompt: 'Пиши тепло.',
      tags: ['ru', 'дракон'],
    });
  });

  it('reads a V1 card from its top level', () => {
    const png = buildCharacterCardPng({
      description: 'Дракон.',
      example_dialogue: '<START>',
      first_message: 'Привет.',
      name: 'Эмбер',
      personality: 'Мягкий.',
      scenario: 'Поляна.',
    });

    expect(readPngCharacterCard(png)).toEqual({
      description: 'Дракон.',
      exampleDialogue: '<START>',
      firstMessage: 'Привет.',
      name: 'Эмбер',
      personality: 'Мягкий.',
      scenario: 'Поляна.',
      systemPrompt: '',
      tags: [],
    });
  });

  it.each([
    { data: null },
    { data: 'текст' },
    { data: [] },
  ])('reads the top level of a card whose data is not an object: $data', ({ data }) => {
    expect(readPngCharacterCard(buildCharacterCardPng({ data, name: 'Эмбер' })).name).toBe('Эмбер');
  });

  it('prefers a ccv3 chunk over chara', () => {
    const png = buildPng({
      textChunks: [cardChunk('chara', { data: { name: 'Вторая' } }), cardChunk('ccv3', { data: { name: 'Третья' } })],
    });

    expect(readPngCharacterCard(png).name).toBe('Третья');
  });

  it.each([
    { languageTag: 'ru', translatedKeyword: 'Персонаж' },
    { languageTag: '', translatedKeyword: '' },
  ])('reads an uncompressed iTXt chunk past language tag $languageTag:$translatedKeyword', ({
    languageTag,
    translatedKeyword,
  }) => {
    const png = pngWith(internationalTextChunk({ languageTag, text: Buffer.from(CARD_BASE64), translatedKeyword }));

    expect(readPngCharacterCard(png)).toMatchObject({
      firstMessage: 'Привет, ты тоже пришёл за светлячками?',
      name: 'Эмбер 🐉',
    });
  });

  it('skips a compressed iTXt chunk', () => {
    const compressed = internationalTextChunk({
      compressionFlag: COMPRESSED,
      keyword: 'ccv3',
      text: zlib.deflateSync(CARD_BASE64),
    });
    const readable = internationalTextChunk({
      text: Buffer.from(Buffer.from(JSON.stringify({ name: 'Ирис' }), 'utf8').toString('base64')),
    });

    expect(readPngCharacterCard(pngWith(compressed, readable)).name).toBe('Ирис');
    expect(refusalOf(pngWith(compressed))).toEqual(new InvalidCharacterCardError(NO_CARD_CHUNK));
  });

  it.each([
    { payload: null },
    { payload: [] },
    { payload: [{ name: 'Эмбер' }] },
    { payload: 42 },
    { payload: 'Эмбер' },
    { payload: true },
  ])('rejects a payload that is JSON but not an object: $payload', ({ payload }) => {
    expect(refusalOf(buildCharacterCardPng(payload))).toEqual(new InvalidCharacterCardError(NO_CARD_DATA));
  });

  it.each([
    { text: Buffer.from('{"name": "Эмб', 'utf8').toString('base64'), title: 'a cut-off object' },
    { text: '%%% не base64 %%%', title: 'not base64' },
    { text: '', title: 'empty' },
  ])('rejects a payload that is not JSON: $title', ({ text }) => {
    const png = pngWith(internationalTextChunk({ text: Buffer.from(text, 'utf8') }));

    expect(refusalOf(png)).toEqual(new InvalidCharacterCardError(NOT_JSON));
  });

  it('rejects a PNG without a card chunk', () => {
    const png = buildPng({ textChunks: [{ chunkType: 'tEXt', keyword: 'Software', text: CARD_BASE64 }] });

    expect(refusalOf(png)).toEqual(new InvalidCharacterCardError(NO_CARD_CHUNK));
    expect(pngCarriesCharacterCard(png)).toBe(false);
  });

  it('stops at a chunk that runs past the end of the file', () => {
    const cardThenCutChunk = pngWith(
      internationalTextChunk({ text: Buffer.from(CARD_BASE64) }),
      pngChunk('IDAT', Buffer.alloc(4)),
    ).subarray(0, -IEND_CHUNK_BYTES - 1);
    const cutCardChunk = pngWith(internationalTextChunk({ text: Buffer.from(CARD_BASE64) })).subarray(
      0,
      -IEND_CHUNK_BYTES - 1,
    );

    expect(readPngCharacterCard(cardThenCutChunk).name).toBe('Эмбер 🐉');
    expect(refusalOf(cutCardChunk)).toEqual(new InvalidCharacterCardError(NO_CARD_CHUNK));
    expect(pngCarriesCharacterCard(cutCardChunk)).toBe(false);
  });

  it('reads fields of the wrong type as empty', () => {
    const png = buildCharacterCardPng({
      data: {
        description: null,
        first_mes: ['Привет.'],
        mes_example: 1,
        name: 5,
        personality: {},
        scenario: false,
        system_prompt: null,
        tags: 'ru',
      },
    });

    expect(readPngCharacterCard(png)).toEqual({
      description: '',
      exampleDialogue: '',
      firstMessage: '',
      name: 'Импортированный персонаж',
      personality: '',
      scenario: '',
      systemPrompt: '',
      tags: [],
    });
  });

  it.each([
    {},
    { name: '' },
    { name: ' \u00A0\n' },
    { name: null },
  ])('names a card whose data is %j Импортированный персонаж', (data) => {
    expect(readPngCharacterCard(buildCharacterCardPng({ data })).name).toBe('Импортированный персонаж');
  });

  it('reads the older field name when the current one has the wrong type', () => {
    const png = buildCharacterCardPng({
      data: { example_dialogue: '<START>', first_mes: 5, first_message: 'Привет.', mes_example: null },
    });

    expect(readPngCharacterCard(png)).toMatchObject({ exampleDialogue: '<START>', firstMessage: 'Привет.' });
  });
});

describe('stripPngCharacterCardChunks', () => {
  it('strips chara and ccv3 chunks and keeps the image chunks and IEND', () => {
    const software: PngTextChunk = { chunkType: 'tEXt', keyword: 'Software', text: 'SillyTavern' };
    const png = buildPng({ textChunks: [cardChunk('chara', CARD), software, cardChunk('ccv3', CARD)] });

    expect(stripPngCharacterCardChunks(png)).toEqual(buildPng({ textChunks: [software] }));
  });

  it.each(ENCODINGS)('removes a card stored under $keyword in a $chunkType chunk', (options) => {
    expect(stripPngCharacterCardChunks(buildCharacterCardPng(CARD, options))).toEqual(buildPng());
  });
});

describe('pngCarriesCharacterCard', () => {
  it.each([
    { bytes: Buffer.from('просто текст', 'utf8'), title: 'text' },
    { bytes: Buffer.alloc(0), title: 'empty' },
    { bytes: PNG_SIGNATURE.subarray(0, 4), title: 'a cut signature' },
  ])('reports a buffer that is not a PNG as carrying no card: $title', ({ bytes }) => {
    expect(pngCarriesCharacterCard(bytes)).toBe(false);
    expect(refusalOf(bytes)).toEqual(new InvalidCharacterCardError('Файл не является корректным PNG.'));
  });
});
