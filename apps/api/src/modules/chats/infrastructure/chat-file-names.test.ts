import { isPlainFileName } from '@immersion/contracts/file-names';
import { describe, expect, it } from 'vitest';

import {
  chatAttachmentsDirectoryName,
  chatFileName,
  chatIdFromFileName,
  deletedChatAttachmentsDirectoryName,
  deletedChatFileName,
  hasChatFileExtension,
  isStorableChatId,
} from './chat-file-names.js';

const LONGEST_CHAT_ID = 'a'.repeat(194);
const ACCEPTED_CHAT_IDS = ['2f1c9a4e-6b1d-4c8e-9f3a-7d2b5e8c1a06', 'AbC-mixed_Case', LONGEST_CHAT_ID];

describe('chatIdFromFileName', () => {
  it.each(ACCEPTED_CHAT_IDS)('reads the chat id %s back from the name it is stored under', (chatId) => {
    expect(chatIdFromFileName(chatFileName(chatId))).toBe(chatId);
  });

  it.each([
    ['a space', 'old chat.jsonl'],
    ['a Cyrillic stem', 'чат.jsonl'],
    ['an emoji stem', '💬.jsonl'],
    ['a dot in the stem', 'a.b.jsonl'],
    ['an empty stem', '.jsonl'],
    ['another extension', 'x.txt'],
    ['the extension in another letter case', 'abc.JSONL'],
    ['a stem one character over the length limit', `${'a'.repeat(195)}.jsonl`],
    ['an attachment folder', 'abc.files'],
    ['an atomic-write temp file', '.abc.jsonl.123.2f1c9a4e-6b1d-4c8e-9f3a-7d2b5e8c1a06.tmp'],
  ])('reads no chat id from a name with %s', (_case, fileName) => {
    expect(chatIdFromFileName(fileName)).toBeNull();
  });
});

describe('isStorableChatId', () => {
  it.each(ACCEPTED_CHAT_IDS)('accepts %s', (chatId) => {
    expect(isStorableChatId(chatId)).toBe(true);
  });

  it.each(['', 'old chat', 'чат', 'a/b', '..', 'a'.repeat(195)])('rejects %j', (chatId) => {
    expect(isStorableChatId(chatId)).toBe(false);
  });
});

describe('hasChatFileExtension', () => {
  it.each([
    ['abc.jsonl', true],
    ['old chat.jsonl', true],
    ['abc.JSONL', true],
    ['abc.files', false],
    ['abc.jsonl.tmp', false],
  ])('reports %s as %s', (fileName, expected) => {
    expect(hasChatFileExtension(fileName)).toBe(expected);
  });
});

describe('chatAttachmentsDirectoryName', () => {
  it('names the attachment folder after the chat id', () => {
    expect(chatAttachmentsDirectoryName('abc')).toBe('abc.files');
  });
});

describe('deleted chat names', () => {
  it.each(
    ACCEPTED_CHAT_IDS,
  )('keep the names a delete moves %s to plain file names that no chat list reads', (chatId) => {
    for (const name of [deletedChatFileName(chatId), deletedChatAttachmentsDirectoryName(chatId)]) {
      expect(isPlainFileName(name)).toBe(true);
      expect(hasChatFileExtension(name)).toBe(false);
      expect(chatIdFromFileName(name)).toBeNull();
    }
  });

  it('name the moved transcript and the moved attachment folder apart from the live ones', () => {
    expect(
      new Set([
        chatFileName('abc'),
        chatAttachmentsDirectoryName('abc'),
        deletedChatFileName('abc'),
        deletedChatAttachmentsDirectoryName('abc'),
      ]).size,
    ).toBe(4);
  });
});
