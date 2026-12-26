import { describe, expect, it } from 'vitest';

import { decodeLogTail } from './decode-log-tail.js';

function decode(text: string, { maxLines = 100, startsMidFile = false } = {}): string[] {
  return decodeLogTail(Buffer.from(text, 'utf8'), { maxLines, startsMidFile });
}

describe('decodeLogTail', () => {
  it('has no lines for an empty log', () => {
    expect(decode('')).toEqual([]);
  });

  it('keeps only the last lines asked for, skipping blank ones', () => {
    expect(decode('one\r\n\ntwo\n\r\nthree\n', { maxLines: 2 })).toEqual(['two', 'three']);
  });

  it('strips the carriage return of CRLF lines and keeps a last line that is not ended yet', () => {
    expect(decode('загрузка модели\r\nслои: 12')).toEqual(['загрузка модели', 'слои: 12']);
  });

  it('shows a progress line that overwrites itself as its latest state, ended or not', () => {
    expect(decode('10%\r55%\r100%\r\nпрогрев 1/3\rпрогрев 2/3\r')).toEqual(['100%', 'прогрев 2/3']);
  });

  it('drops the line the tail starts inside of', () => {
    expect(decode('ец строки\nцелая строка\n', { startsMidFile: true })).toEqual(['целая строка']);
  });

  it('shows the end of a line longer than the tail, without the character it was cut in', () => {
    const cutInsideCharacter = Buffer.from('ёжик без конца', 'utf8').subarray(1);

    expect(decodeLogTail(cutInsideCharacter, { maxLines: 100, startsMidFile: true })).toEqual(['жик без конца']);
  });

  it('leaves out a character the server has written only half of', () => {
    const halfWritten = Buffer.from('слои: Ж', 'utf8').subarray(0, -1);

    expect(decodeLogTail(halfWritten, { maxLines: 100, startsMidFile: false })).toEqual(['слои: ']);
  });

  it('reads bytes that are not UTF-8 as replacement characters instead of failing', () => {
    const broken = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(' ok\n')]);

    expect(decodeLogTail(broken, { maxLines: 100, startsMidFile: false })).toEqual(['\uFFFD\uFFFD ok']);
  });
});
