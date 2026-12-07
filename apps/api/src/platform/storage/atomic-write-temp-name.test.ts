import { randomUUID } from 'node:crypto';

import { PLAIN_FILE_NAME_MAX_LENGTH } from '@immersion/contracts/file-names';
import { describe, expect, it } from 'vitest';

import { atomicWriteTempName, isAtomicWriteTempName } from './atomic-write-temp-name.js';

const UUID = '0f8e5b2a-3c4d-4e5f-8a9b-0c1d2e3f4a5b';

describe('atomicWriteTempName', () => {
  it.each([
    ['user-settings.json', 1234, '.user-settings.json.1234.0f8e5b2a-3c4d-4e5f-8a9b-0c1d2e3f4a5b.tmp'],
    ['.llm-server.json', 7, '..llm-server.json.7.0f8e5b2a-3c4d-4e5f-8a9b-0c1d2e3f4a5b.tmp'],
    ['chat.jsonl', 99999, '.chat.jsonl.99999.0f8e5b2a-3c4d-4e5f-8a9b-0c1d2e3f4a5b.tmp'],
    ['Мой персонаж 🐉.json', 42, '.Мой персонаж 🐉.json.42.0f8e5b2a-3c4d-4e5f-8a9b-0c1d2e3f4a5b.tmp'],
  ])('names the temporary file of %s in the format leftovers from earlier versions already use', (base, pid, expected) => {
    expect(atomicWriteTempName(base, pid, UUID)).toBe(expected);
    expect(isAtomicWriteTempName(expected)).toBe(true);
  });

  it('builds a recognisable name for a non-ASCII base at the plain-file-name length limit and a ten-digit pid', () => {
    const base = `${'я'.repeat(PLAIN_FILE_NAME_MAX_LENGTH - '.json'.length)}.json`;
    const tempName = atomicWriteTempName(base, 4_294_967_295, UUID);

    expect(base).toHaveLength(PLAIN_FILE_NAME_MAX_LENGTH);
    expect(tempName).toHaveLength(253);
    expect(isAtomicWriteTempName(tempName)).toBe(true);
  });

  it('builds a recognisable name from the real process id and a random UUID', () => {
    expect(isAtomicWriteTempName(atomicWriteTempName('chat.jsonl', process.pid, randomUUID()))).toBe(true);
  });

  it.each([
    ['an empty base name', '', 1234, UUID],
    ['a base name with a path separator', 'chats/chat.jsonl', 1234, UUID],
    ['a zero pid', 'chat.jsonl', 0, UUID],
    ['a negative pid', 'chat.jsonl', -5, UUID],
    ['an upper-case UUID', 'chat.jsonl', 1234, UUID.toUpperCase()],
    ['a UUID without dashes', 'chat.jsonl', 1234, UUID.replaceAll('-', '')],
  ])('refuses to build a name the reclaimer would not recognise: %s', (_case, base, pid, uniqueId) => {
    expect(() => atomicWriteTempName(base, pid, uniqueId)).toThrow(RangeError);
  });
});

describe('isAtomicWriteTempName', () => {
  it.each([
    ['.gitkeep'],
    ['notes.tmp'],
    ['x.tmp'],
    ['.tmp'],
    ['user-settings.json'],
    [`user-settings.json.1234.${UUID}.tmp`],
    [`..1234.${UUID}.tmp`],
    [`.user-settings.json.abc.${UUID}.tmp`],
    [`.user-settings.json.-1234.${UUID}.tmp`],
    [`.user-settings.json.01234.${UUID}.tmp`],
    [`.user-settings.json.1234.${UUID.toUpperCase()}.tmp`],
    [`.user-settings.json.1234.${UUID.replaceAll('-', '')}.tmp`],
    [`.user-settings.json.1234.${UUID.slice(0, -1)}.tmp`],
    [`.user-settings.json.1234.${UUID}`],
    [`.user-settings.json.1234.${UUID}.TMP`],
    [`.user-settings.json.1234.${UUID}.tmp.bak`],
    [`.user-settings.json.1234.${UUID}.tmp `],
    [` .user-settings.json.1234.${UUID}.tmp`],
    [`.user-settings.json.${UUID}.tmp`],
    [`.user-settings.json.1234.tmp`],
  ])('does not mistake %j for a temporary file of the atomic writer', (fileName) => {
    expect(isAtomicWriteTempName(fileName)).toBe(false);
  });
});
