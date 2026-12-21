import { describe, expect, it } from 'vitest';

import { MalformedChatFileError } from '../domain/chat-errors.js';
import { createDefaultChatGenerationSettings } from '../domain/chat-records.js';
import {
  checkChatFileText,
  parseChatTranscript,
  parseChatTranscriptLeniently,
  parseStoredRecord,
  readStoredChatLines,
  toStoredChatLine,
} from './chat-jsonl-codec.js';

const header = JSON.stringify({
  chat_metadata: { createdAt: '2026-01-01T00:00:00.000Z', title: '  Маяк  ', updatedAt: '2026-01-01T00:00:02.000Z' },
  character_name: 'Смотритель',
  lorebook_ids: ['мир.json', '', 7],
  user_name: 'Тестер',
});
const question = JSON.stringify({ is_user: true, mes: 'Сколько окон у маяка?', send_date: '2026-01-01T00:00:01.000Z' });
const answer = JSON.stringify({
  extra: { reasoning: 'Считаю окна.', stopped_at_token_limit: true },
  is_user: false,
  mes: 'Двенадцать 🌊',
  send_date: '2026-01-01T00:00:02.000Z',
});
const system = JSON.stringify({ extra: { type: 'system' }, is_user: false, mes: 'Сцена меняется.' });

function file(...lines: string[]): string {
  return `${lines.join('\n')}\n`;
}

function malformedReasonOf(text: string): unknown {
  try {
    parseChatTranscript('codec-chat', text);
  } catch (error) {
    return error instanceof MalformedChatFileError
      ? { lineNumber: error.lineNumber, reason: error.reason }
      : `unexpected ${String(error)}`;
  }

  return 'parsed';
}

describe('chat JSONL codec', () => {
  it.each([
    ['a null line', 'null'],
    ['an array line', '[]'],
    ['a number line', '123'],
    ['a string line', '"строка"'],
  ])('treats %s as a malformed file in strict mode', (_, line) => {
    expect(malformedReasonOf(file(header, question, line, answer))).toEqual({ lineNumber: 3, reason: 'not-an-object' });
  });

  it('treats a non-object first line as a malformed file in strict mode', () => {
    expect(malformedReasonOf(file('null', question))).toEqual({ lineNumber: 1, reason: 'not-an-object' });
  });

  it('treats a line that is not JSON as a malformed file in strict mode', () => {
    expect(malformedReasonOf(file(header, '{"mes": "оборвано'))).toEqual({ lineNumber: 2, reason: 'invalid-json' });
  });

  it.each([
    ['no bytes', ''],
    ['only blank lines', '\n  \r\n\t\n'],
  ])('throws for an empty file with %s in strict mode', (_, text) => {
    expect(malformedReasonOf(text)).toEqual({ lineNumber: null, reason: 'empty-file' });
  });

  it('rejects a header after the first line in strict mode, counting blank lines in the line number', () => {
    expect(malformedReasonOf(file(header, '', question, header))).toEqual({
      lineNumber: 4,
      reason: 'header-outside-first-line',
    });
  });

  it('reads a later line with only a user name as a message, not a second header', () => {
    const { transcript } = parseChatTranscript('codec-chat', file(header, JSON.stringify({ user_name: 'Тестер' })));

    expect(transcript.messages.map(({ content, role }) => ({ content, role }))).toEqual([
      { content: '', role: 'assistant' },
    ]);
  });

  it('reads a header-only file as a chat without messages', () => {
    const { transcript } = parseChatTranscript('codec-chat', file(header));

    expect(transcript.header?.title).toBe('Маяк');
    expect(transcript.messages).toEqual([]);
  });

  it('reads CRLF line ends and a leading byte order mark like plain LF', () => {
    const plain = parseChatTranscript('codec-chat', file(header, question, answer));
    const windows = parseChatTranscript('codec-chat', `\uFEFF${[header, question, answer].join('\r\n')}\r\n`);

    expect(windows).toEqual(plain);
  });

  it('maps the header and messages, keeping stored dates verbatim and unknown fields', () => {
    const storedQuestion = JSON.stringify({ is_user: true, mes: 'Вопрос', name: 'Тестер', swipes: ['Вопрос'] });
    const { damage, transcript } = parseChatTranscript('codec-chat', file(header, storedQuestion, answer, system));

    expect(transcript.chatId).toBe('codec-chat');
    expect(transcript.header).toMatchObject({
      characterId: null,
      characterName: 'Смотритель',
      createdAt: '2026-01-01T00:00:00.000Z',
      generationSettings: createDefaultChatGenerationSettings(),
      lorebookIds: ['мир.json'],
      scenarioName: null,
      storedMetadataFields: {
        createdAt: '2026-01-01T00:00:00.000Z',
        title: '  Маяк  ',
        updatedAt: '2026-01-01T00:00:02.000Z',
      },
      title: 'Маяк',
      updatedAt: '2026-01-01T00:00:02.000Z',
      userName: 'Тестер',
    });
    expect(transcript.messages).toEqual([
      {
        attachments: [],
        content: 'Вопрос',
        createdAt: null,
        reasoning: null,
        role: 'user',
        stoppedAtTokenLimit: false,
        storedExtraFields: {},
        storedFields: { is_user: true, mes: 'Вопрос', name: 'Тестер', swipes: ['Вопрос'] },
      },
      {
        attachments: [],
        content: 'Двенадцать 🌊',
        createdAt: '2026-01-01T00:00:02.000Z',
        reasoning: 'Считаю окна.',
        role: 'assistant',
        stoppedAtTokenLimit: true,
        storedExtraFields: { reasoning: 'Считаю окна.', stopped_at_token_limit: true },
        storedFields: JSON.parse(answer),
      },
      expect.objectContaining({ content: 'Сцена меняется.', createdAt: null, role: 'system' }),
    ]);
    expect(damage).toEqual({
      damagedWorldNotesChronicleRanges: 0,
      damagedWorldNotesHistorySnapshots: 0,
      degradedGenerationSettingKeys: [],
      malformedWorldNotes: false,
      skippedAttachmentFiles: [],
    });
  });

  it('reads a legacy file without a header', () => {
    const { transcript } = parseChatTranscript('codec-chat', file(question, answer));

    expect(transcript.header).toBeNull();
    expect(transcript.messages.map(({ content }) => content)).toEqual(['Сколько окон у маяка?', 'Двенадцать 🌊']);
  });

  it('reads stored attachments and reports names that are not plain file names', () => {
    const withImages = JSON.stringify({
      extra: {
        attachments: [
          { file: 'окно.png', mime: 'image/png' },
          { file: '../чужое.png', mime: 'image/png' },
          { file: 'звук.mp3', mime: 'audio/mpeg' },
          null,
        ],
      },
      is_user: true,
      mes: 'Смотри',
    });
    const { damage, transcript } = parseChatTranscript('codec-chat', file(header, withImages));

    expect(transcript.messages[0]?.attachments).toEqual([{ id: 'окно.png', mimeType: 'image/png' }]);
    expect(damage.skippedAttachmentFiles).toEqual(['../чужое.png']);
  });

  it('degrades invalid generation settings per field and returns the degraded keys instead of throwing', () => {
    const withSettings = JSON.stringify({
      chat_metadata: { title: 'Настройки' },
      generation_settings: { sampler_preset_id: '', sampling: { top_k: -1 }, system_prompt: 'Коротко.' },
    });

    for (const parse of [parseChatTranscript, parseChatTranscriptLeniently]) {
      const { damage, transcript } = parse('codec-chat', file(withSettings, question));

      expect(transcript.header?.title).toBe('Настройки');
      expect(transcript.header?.generationSettings).toMatchObject({
        samplerPresetId: null,
        sampling: { topK: null },
        systemPrompt: 'Коротко.',
      });
      expect(damage.degradedGenerationSettingKeys).toEqual([
        'generation_settings.sampler_preset_id',
        'generation_settings.sampling.top_k',
      ]);
    }
  });

  it('reports malformed world notes as damage and reads them as the defaults', () => {
    const withNotes = JSON.stringify({ chat_metadata: { title: 'Заметки' }, world_notes: 'не объект' });
    const { damage, transcript } = parseChatTranscript('codec-chat', file(withNotes, question));

    expect(damage.malformedWorldNotes).toBe(true);
    expect(transcript.header?.worldNotes).toMatchObject({ enabled: false, text: '' });
  });

  it('skips and counts a null line, a line that is not JSON and a second header in lenient mode', () => {
    const { skippedLines, transcript } = parseChatTranscriptLeniently(
      'codec-chat',
      file(header, question, 'null', 'не JSON', header, answer),
    );

    expect(skippedLines).toBe(3);
    expect(transcript.messages.map(({ content }) => content)).toEqual(['Сколько окон у маяка?', 'Двенадцать 🌊']);
  });

  it('keeps reasoning, the token-limit flag and system lines in lenient mode', () => {
    const { skippedLines, transcript } = parseChatTranscriptLeniently('codec-chat', file(header, answer, system));

    expect(skippedLines).toBe(0);
    expect(
      transcript.messages.map(({ reasoning, role, stoppedAtTokenLimit }) => ({ reasoning, role, stoppedAtTokenLimit })),
    ).toEqual([
      { reasoning: 'Считаю окна.', role: 'assistant', stoppedAtTokenLimit: true },
      { reasoning: null, role: 'system', stoppedAtTokenLimit: false },
    ]);
  });

  it('reads an unparsable first line as a skipped line, not a header, in lenient mode', () => {
    const { skippedLines, transcript } = parseChatTranscriptLeniently('codec-chat', file('это не заголовок', question));

    expect(skippedLines).toBe(1);
    expect(transcript.header).toBeNull();
    expect(transcript.messages).toHaveLength(1);
  });

  it('reads an empty file as no messages in lenient mode', () => {
    expect(parseChatTranscriptLeniently('codec-chat', '')).toMatchObject({
      skippedLines: 0,
      transcript: { header: null, messages: [] },
    });
  });

  it('checks a file text for the count script without any I/O', () => {
    expect(checkChatFileText(file(header, question))).toEqual({ ok: true });
    expect(checkChatFileText(file(header, '[]'))).toEqual({ ok: false, reason: 'not-an-object' });
    expect(checkChatFileText(file(header, '{'))).toEqual({ ok: false, reason: 'invalid-json' });
    expect(checkChatFileText('')).toEqual({ ok: false, reason: 'empty-file' });
    expect(checkChatFileText(file(question, header))).toEqual({ ok: false, reason: 'header-outside-first-line' });
  });

  it('encodes a message into a line that reads back as the same message', () => {
    const message = {
      attachments: [{ id: 'окно.png', mimeType: 'image/png' as const }],
      content: 'Двенадцать',
      createdAt: '2026-01-01T00:00:02.000Z',
      reasoning: 'Считаю окна.',
      role: 'assistant' as const,
      stoppedAtTokenLimit: true,
    };
    const line = JSON.stringify(toStoredChatLine(message));
    const [read] = parseChatTranscript('codec-chat', file(header, line)).transcript.messages;

    expect(read).toMatchObject(message);
    expect(toStoredChatLine({ content: 'Сцена', createdAt: '2026-01-01T00:00:03.000Z', role: 'system' })).toEqual({
      extra: { type: 'system' },
      is_user: false,
      mes: 'Сцена',
      send_date: '2026-01-01T00:00:03.000Z',
    });
    expect(toStoredChatLine({ content: 'Привет', createdAt: '2026-01-01T00:00:04.000Z', role: 'user' })).toEqual({
      is_user: true,
      mes: 'Привет',
      send_date: '2026-01-01T00:00:04.000Z',
    });
  });

  it('splits the raw lines of a file into the header record and the message lines', () => {
    expect(readStoredChatLines('codec-chat', `${header}\r\n\r\n${question}\r\n`)).toEqual({
      header: JSON.parse(header),
      messageLines: [question],
    });
    expect(readStoredChatLines('codec-chat', file(question))).toEqual({ header: null, messageLines: [question] });
  });

  it('keeps an own __proto__ key of a stored line, its metadata and its extra as a stored field', () => {
    const protoHeader = '{"chat_metadata":{"__proto__":{"мета":1}},"__proto__":{"keep":1},"user_name":"u"}';
    const protoMessage = '{"__proto__":{"keep":2},"extra":{"__proto__":{"доп":3}},"is_user":true,"mes":"привет"}';
    const { transcript } = parseChatTranscript('codec-chat', file(protoHeader, protoMessage));
    const [message] = transcript.messages;

    expect(JSON.stringify(transcript.header?.storedFields)).toBe(protoHeader);
    expect(JSON.stringify(transcript.header?.storedMetadataFields)).toBe('{"__proto__":{"мета":1}}');
    expect(JSON.stringify(message?.storedFields)).toBe(protoMessage);
    expect(JSON.stringify(message?.storedExtraFields)).toBe('{"__proto__":{"доп":3}}');
    expect(JSON.stringify(readStoredChatLines('codec-chat', file(protoHeader)).header)).toBe(protoHeader);
    expect(JSON.stringify(parseStoredRecord('codec-chat', protoMessage, 2))).toBe(protoMessage);
  });

  it('refuses a raw record that is not a JSON object', () => {
    expect(parseStoredRecord('codec-chat', question, 2)).toEqual(JSON.parse(question));
    expect(() => parseStoredRecord('codec-chat', 'null', 2)).toThrow(MalformedChatFileError);
  });
});
