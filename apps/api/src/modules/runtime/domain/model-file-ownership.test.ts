import { describe, expect, it } from 'vitest';

import { pickModelFileOwners } from './model-file-ownership.js';
import { modelFileIdentity } from './same-model-file.js';

interface ScannedFile {
  readonly name: string;
  readonly path: string;
  readonly folderDepth: number;
  readonly sourceIndex: number;
}

function pickOwnersOnWindows(files: readonly ScannedFile[]) {
  return pickModelFileOwners(files.map((file) => ({ ...file, identity: modelFileIdentity(file.path, 'win32') })));
}

describe('pickModelFileOwners', () => {
  it('keeps a file inside an explicitly configured model folder under that folder, even when its root comes first', () => {
    const owners = pickOwnersOnWindows([
      {
        name: 'TheDrummer/Cydonia-24B/cydonia.gguf',
        path: 'D:\\models\\TheDrummer\\Cydonia-24B\\cydonia.gguf',
        folderDepth: 2,
        sourceIndex: 0,
      },
      {
        name: 'cydonia.gguf',
        path: 'D:\\models\\TheDrummer\\Cydonia-24B\\cydonia.gguf',
        folderDepth: 0,
        sourceIndex: 1,
      },
    ]);

    expect(owners.map((owner) => owner.name)).toEqual(['cydonia.gguf']);
  });

  it('keeps the first configured folder that a single-level scan already reached, as before recursion', () => {
    const owners = pickOwnersOnWindows([
      { name: 'qwen/qwen.gguf', path: 'D:\\models\\qwen\\qwen.gguf', folderDepth: 1, sourceIndex: 0 },
      { name: 'qwen.gguf', path: 'D:\\models\\qwen\\qwen.gguf', folderDepth: 0, sourceIndex: 1 },
    ]);

    expect(owners.map((owner) => owner.name)).toEqual(['qwen/qwen.gguf']);
  });

  it('gives a file only a recursive scan reaches to the first configured folder that holds it', () => {
    const owners = pickOwnersOnWindows([
      { name: 'b/c/deep.gguf', path: 'D:\\models\\a\\b\\c\\deep.gguf', folderDepth: 3, sourceIndex: 1 },
      { name: 'a/b/c/deep.gguf', path: 'D:\\models\\a\\b\\c\\deep.gguf', folderDepth: 3, sourceIndex: 0 },
      { name: 'c/deep.gguf', path: 'D:\\models\\a\\b\\c\\deep.gguf', folderDepth: 2, sourceIndex: 2 },
    ]);

    expect(owners.map((owner) => owner.name)).toEqual(['a/b/c/deep.gguf']);
  });

  it('treats configured folders spelled in another letter case as the same files on Windows', () => {
    const owners = pickOwnersOnWindows([
      { name: 'Модель.gguf', path: 'd:\\модели\\Модель.gguf', folderDepth: 0, sourceIndex: 0 },
      { name: 'Модель.gguf', path: 'D:\\Модели\\Модель.gguf', folderDepth: 0, sourceIndex: 1 },
    ]);

    expect(owners).toEqual([
      {
        name: 'Модель.gguf',
        path: 'd:\\модели\\Модель.gguf',
        identity: modelFileIdentity('D:\\Модели\\Модель.gguf', 'win32'),
        folderDepth: 0,
        sourceIndex: 0,
        reachablePaths: ['d:\\модели\\Модель.gguf', 'D:\\Модели\\Модель.gguf'],
      },
    ]);
  });

  it('remembers every path that reaches a file, whichever candidate owns it', () => {
    const owners = pickModelFileOwners([
      { path: 'E:\\Ссылка\\Модель.gguf', identity: 'one', folderDepth: 2, sourceIndex: 0 },
      { path: 'D:\\Модели\\Модель.gguf', identity: 'one', folderDepth: 0, sourceIndex: 1 },
      { path: 'F:\\Ещё\\Модель.gguf', identity: 'one', folderDepth: 0, sourceIndex: 2 },
      { path: 'D:\\Модели\\Другая.gguf', identity: 'two', folderDepth: 0, sourceIndex: 1 },
    ]);

    expect(owners.map((owner) => [owner.path, owner.reachablePaths])).toEqual([
      ['D:\\Модели\\Модель.gguf', ['E:\\Ссылка\\Модель.gguf', 'D:\\Модели\\Модель.gguf', 'F:\\Ещё\\Модель.gguf']],
      ['D:\\Модели\\Другая.gguf', ['D:\\Модели\\Другая.gguf']],
    ]);
  });

  it('keeps files that share a name in different folders apart', () => {
    const owners = pickOwnersOnWindows([
      { name: 'model.gguf', path: 'D:\\models\\model.gguf', folderDepth: 0, sourceIndex: 0 },
      { name: 'a/model.gguf', path: 'D:\\models\\a\\model.gguf', folderDepth: 1, sourceIndex: 0 },
    ]);

    expect(owners.map((owner) => owner.name)).toEqual(['model.gguf', 'a/model.gguf']);
  });
});
