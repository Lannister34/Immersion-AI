import { describe, expect, it } from 'vitest';

import {
  LibraryPromptFileError,
  libraryPromptFileName,
  parseLibraryPromptFile,
  serializeLibraryPromptFile,
} from './library-prompt-file';

const DRAGON = '\u{1F409}';

describe('parseLibraryPromptFile', () => {
  it('reads an exported prompt back as it was written', () => {
    const exported = serializeLibraryPromptFile({
      keepWorldNotes: true,
      name: `Ведущий ${DRAGON}`,
      text: 'Веди игру для {{user}}.',
    });

    expect(parseLibraryPromptFile(exported, 'Что угодно.json')).toEqual({
      keepWorldNotes: true,
      name: `Ведущий ${DRAGON}`,
      text: 'Веди игру для {{user}}.',
    });
  });

  it('names a .json prompt without a name, and any .txt or .md prompt, after its file', () => {
    expect(parseLibraryPromptFile('{"text":"Текст."}', 'Ночной город.json')).toEqual({
      keepWorldNotes: false,
      name: 'Ночной город',
      text: 'Текст.',
    });
    expect(parseLibraryPromptFile('Простой текст.', 'Гейм-мастер.txt')).toEqual({
      keepWorldNotes: false,
      name: 'Гейм-мастер',
      text: 'Простой текст.',
    });
    expect(parseLibraryPromptFile('# Заголовок', 'Заметки.md').name).toBe('Заметки');
  });

  it('refuses broken JSON, a non-object, a blank text and a text over the limit with Russian reasons', () => {
    expect(() => parseLibraryPromptFile('{ "text": ', 'Сломанный.json')).toThrow(LibraryPromptFileError);
    expect(() => parseLibraryPromptFile('[]', 'Список.json')).toThrow('JSON-объект');
    expect(() => parseLibraryPromptFile('  \n ', 'Пустой.txt')).toThrow('нет текста');
    expect(() => parseLibraryPromptFile('ы'.repeat(20_001), 'Длинный.txt')).toThrow('до 20 000');
  });
});

describe('libraryPromptFileName', () => {
  it('keeps non-ASCII names and replaces characters a file name cannot hold', () => {
    expect(libraryPromptFileName(`Ведущий ${DRAGON}`)).toBe(`Ведущий ${DRAGON}.json`);
    expect(libraryPromptFileName('Сцена: акт 1/2?')).toBe('Сцена_ акт 1_2_.json');
    expect(libraryPromptFileName('   ')).toBe('prompt.json');
  });
});
