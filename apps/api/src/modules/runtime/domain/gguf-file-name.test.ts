import { describe, expect, it } from 'vitest';

import { ggufFileStem, isGgufFileName } from './gguf-file-name.js';

describe('gguf file names', () => {
  it.each([
    ['Модель.gguf', 'Модель'],
    ['Модель.GGUF', 'Модель'],
    ['Модель-Q4_K_M.GgUf', 'Модель-Q4_K_M'],
    ['архив.gguf.gguf', 'архив.gguf'],
  ])('reads %s as a model file with the stem %s, whatever the letter case', (fileName, stem) => {
    expect(isGgufFileName(fileName)).toBe(true);
    expect(ggufFileStem(fileName)).toBe(stem);
  });

  it.each([
    'Модель.gguf.part',
    'Модель.GGUF ',
    'gguf',
    'Модельgguf',
    'Модель.gguf\n',
    '',
  ])('does not read %j as a model file', (fileName) => {
    expect(isGgufFileName(fileName)).toBe(false);
    expect(ggufFileStem(fileName)).toBe(fileName);
  });
});
