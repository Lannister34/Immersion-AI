import { describe, expect, it } from 'vitest';
import { blankTranscriptHeader } from '../domain/blank-transcript-header.js';
import { MalformedChatFileError } from '../domain/chat-errors.js';
import { type AppendChatMessageInput, createDefaultChatGenerationSettings } from '../domain/chat-records.js';
import type { TranscriptEdit } from '../domain/chat-transcript.js';
import { newChatTranscript } from '../domain/new-chat-transcript.js';
import { setTranscriptLorebooks, touchTranscript } from '../domain/transcript-header-edits.js';
import {
  continueLastAssistantMessage,
  removeMessage,
  replaceMessageContent,
  truncateMessagesFrom,
} from '../domain/transcript-message-edits.js';
import {
  checkChatFileText,
  parseChatTranscript,
  parseChatTranscriptLeniently,
  serializeChatTranscript,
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

    expect(transcript.header.title).toBe('Маяк');
    expect(transcript.messages).toEqual([]);
  });

  it('reads CRLF line ends and a leading byte order mark like plain LF', () => {
    const plain = parseChatTranscript('codec-chat', file(header, question, answer));
    const windows = parseChatTranscript('codec-chat', `\uFEFF${[header, question, answer].join('\r\n')}\r\n`);

    expect(windows.transcript).toEqual(plain.transcript);
    expect(windows.damage).toEqual(plain.damage);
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

    expect(transcript.header).toEqual(blankTranscriptHeader());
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

      expect(transcript.header.title).toBe('Настройки');
      expect(transcript.header.generationSettings).toMatchObject({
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
    expect(transcript.header.worldNotes).toMatchObject({ enabled: false, text: '' });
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
    expect(transcript.header).toEqual(blankTranscriptHeader());
    expect(transcript.messages).toHaveLength(1);
  });

  it('reads an empty file as no messages in lenient mode', () => {
    expect(parseChatTranscriptLeniently('codec-chat', '')).toMatchObject({
      skippedLines: 0,
      transcript: { header: blankTranscriptHeader(), messages: [] },
    });
  });

  it('checks a file text for the count script without any I/O', () => {
    expect(checkChatFileText(file(header, question))).toEqual({ ok: true });
    expect(checkChatFileText(file(header, '[]'))).toEqual({ ok: false, reason: 'not-an-object' });
    expect(checkChatFileText(file(header, '{'))).toEqual({ ok: false, reason: 'invalid-json' });
    expect(checkChatFileText('')).toEqual({ ok: false, reason: 'empty-file' });
    expect(checkChatFileText(file(question, header))).toEqual({ ok: false, reason: 'header-outside-first-line' });
  });

  function newChatFile(...seedMessages: AppendChatMessageInput[]): string {
    return serializeChatTranscript(
      newChatTranscript({
        createdAt: '2026-01-01T00:00:00.000Z',
        id: 'codec-chat',
        seedMessages,
        title: 'Маяк',
        userName: 'Тестер',
      }),
    );
  }

  it('writes a new message as a line that reads back as the same message', () => {
    const message: AppendChatMessageInput = {
      attachments: [{ id: 'окно.png', mimeType: 'image/png' }],
      content: 'Двенадцать',
      createdAt: '2026-01-01T00:00:02.000Z',
      reasoning: 'Считаю окна.',
      role: 'assistant',
      stoppedAtTokenLimit: true,
    };

    expect(parseChatTranscript('codec-chat', newChatFile(message)).transcript.messages[0]).toMatchObject(message);
  });

  it('writes a plain message without an extra block and a system message as a system line', () => {
    const [, plain = '', scene = ''] = newChatFile(
      { content: 'Привет', createdAt: '2026-01-01T00:00:04.000Z', role: 'user' },
      { content: 'Сцена', createdAt: '2026-01-01T00:00:03.000Z', role: 'system' },
    ).split('\n');

    expect(JSON.parse(plain)).toEqual({ is_user: true, mes: 'Привет', send_date: '2026-01-01T00:00:04.000Z' });
    expect(JSON.parse(scene)).toEqual({
      extra: { type: 'system' },
      is_user: false,
      mes: 'Сцена',
      send_date: '2026-01-01T00:00:03.000Z',
    });
  });

  function rewrite(text: string, edit: TranscriptEdit): string {
    const { source, transcript } = parseChatTranscript('codec-chat', text);
    return serializeChatTranscript(edit(transcript), source);
  }

  it('keeps every line an edit does not touch byte for byte, whatever its spacing and key order', () => {
    const spaced = '{ "mes" : "\\u041fривет", "swipes":[ 1.0, 2 ],   "is_user":true }';
    const [, ...lines] = rewrite(file(header, spaced, answer, system), (chat) =>
      replaceMessageContent(chat, 2, 'Девять'),
    ).split('\n');

    expect(lines).toEqual([spaced, expect.stringContaining('"mes":"Девять"'), system, '']);
  });

  it('changes only the text and the token-limit flag of an edited or continued line', () => {
    const stored = JSON.stringify({
      extra: { api: 'local', reasoning: 'мысль', stopped_at_token_limit: true },
      is_user: false,
      mes: 'Ответ',
      name: 'Ассистент',
      send_date: '1 января 2026 г.',
      swipes: ['Ответ', 'другой вариант'],
    });
    const lineAfter = (edit: TranscriptEdit): unknown =>
      JSON.parse(rewrite(file(header, stored), edit).split('\n')[1] ?? '');

    expect(lineAfter((chat) => replaceMessageContent(chat, 1, 'Правка'))).toEqual({
      ...JSON.parse(stored),
      extra: { api: 'local', reasoning: 'мысль' },
      mes: 'Правка',
    });
    expect(
      lineAfter((chat) =>
        continueLastAssistantMessage(chat, {
          continuation: ' и ещё',
          expectedContentPrefix: 'Ответ',
          expectedMessageIndex: 1,
          stoppedAtTokenLimit: true,
        }),
      ),
    ).toEqual({ ...JSON.parse(stored), mes: 'Ответ и ещё' });
  });

  it('keeps an extra that is not an object as it is when its message is edited', () => {
    const stored = JSON.stringify({ extra: 'строка', is_user: true, mes: 'Вопрос' });
    const [, line = ''] = rewrite(file(header, stored), (chat) => replaceMessageContent(chat, 1, 'Правка')).split('\n');

    expect(JSON.parse(line)).toEqual({ extra: 'строка', is_user: true, mes: 'Правка' });
  });

  it('keeps the unknown header fields and the stored form of the values a header edit does not change', () => {
    const storedHeader = JSON.parse(header) as Record<string, unknown>;
    const withUnknown = JSON.stringify({ ...storedHeader, chat_id_hash: 42, world_notes: 'не объект' });
    const [touched = ''] = rewrite(file(withUnknown), (chat) =>
      touchTranscript(chat, '2026-01-01T00:00:09.000Z'),
    ).split('\n');
    const [rebound = ''] = rewrite(file(withUnknown), (chat) => setTranscriptLorebooks(chat, ['остров.json'])).split(
      '\n',
    );

    expect(JSON.parse(touched)).toMatchObject({
      chat_id_hash: 42,
      chat_metadata: { title: '  Маяк  ', updatedAt: '2026-01-01T00:00:09.000Z' },
      lorebook_ids: ['мир.json', '', 7],
      world_notes: 'не объект',
    });
    expect(JSON.parse(rebound)).toMatchObject({ lorebook_ids: ['остров.json'], world_notes: 'не объект' });
  });

  it('keeps a notes block it cannot read through a message removal, an edit and a truncation', () => {
    const withBrokenNotes = JSON.stringify({ ...JSON.parse(header), world_notes: { enabled: 'да', text: 7 } });

    for (const edit of [
      (chat) => removeMessage(chat, 1),
      (chat) => replaceMessageContent(chat, 1, 'Правка'),
      (chat) => truncateMessagesFrom(chat, 1),
    ] satisfies TranscriptEdit[]) {
      const [rewritten = ''] = rewrite(file(withBrokenNotes, question, answer), edit).split('\n');

      expect(JSON.parse(rewritten)).toMatchObject({ world_notes: { enabled: 'да', text: 7 } });
    }
  });

  it('ends the file with one line feed and joins the lines of a CRLF file with line feeds', () => {
    const windows = `\uFEFF${[header, question, '', answer].join('\r\n')}`;

    expect(
      rewrite(windows, (chat) => touchTranscript(chat, '2026-01-01T00:00:09.000Z'))
        .split('\n')
        .slice(1),
    ).toEqual([question, answer, '']);
  });

  it('keeps an own __proto__ key of a stored line, its metadata and its extra as a stored field', () => {
    const protoHeader = '{"chat_metadata":{"__proto__":{"мета":1}},"__proto__":{"keep":1},"user_name":"u"}';
    const protoMessage = '{"__proto__":{"keep":2},"extra":{"__proto__":{"доп":3}},"is_user":true,"mes":"привет"}';
    const { transcript } = parseChatTranscript('codec-chat', file(protoHeader, protoMessage));
    const [message] = transcript.messages;

    expect(JSON.stringify(transcript.header.storedFields)).toBe(protoHeader);
    expect(JSON.stringify(transcript.header.storedMetadataFields)).toBe('{"__proto__":{"мета":1}}');
    expect(JSON.stringify(message?.storedFields)).toBe(protoMessage);
    expect(JSON.stringify(message?.storedExtraFields)).toBe('{"__proto__":{"доп":3}}');
  });
});
