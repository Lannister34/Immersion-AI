import { describe, expect, it } from 'vitest';

import { pickModelFileOwners } from './model-file-ownership.js';
import { modelFileIdentity } from './same-model-file.js';

interface ScannedFile {
  readonly name: string;
  readonly path: string;
  readonly folderDepth: number;
  readonly sourceIndex: number;
  readonly realPath?: string;
}

function pickOwnersOnWindows(files: readonly ScannedFile[]) {
  return pickModelFileOwners(
    files.map(({ realPath, ...file }) => ({
      ...file,
      identity: modelFileIdentity(file.path, 'win32'),
      realIdentity: modelFileIdentity(realPath ?? file.path, 'win32'),
    })),
  );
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

    expect(owners).toMatchObject([
      { name: 'Модель.gguf', path: 'd:\\модели\\Модель.gguf', folderDepth: 0, sourceIndex: 0 },
    ]);
  });

  it('lists a file reached under one name through two links once and remembers the path through each', () => {
    const realPath = 'D:\\Модели\\Модель.gguf';
    const owners = pickOwnersOnWindows([
      { name: 'Модель.gguf', path: 'E:\\Ссылка\\Модель.gguf', realPath, folderDepth: 0, sourceIndex: 0 },
      { name: 'Модель.gguf', path: realPath, folderDepth: 0, sourceIndex: 1 },
      { name: 'Другая.gguf', path: 'D:\\Модели\\Другая.gguf', folderDepth: 0, sourceIndex: 1 },
    ]);

    expect(owners.map((owner) => [owner.path, owner.reachablePaths])).toEqual([
      ['E:\\Ссылка\\Модель.gguf', ['E:\\Ссылка\\Модель.gguf', realPath]],
      ['D:\\Модели\\Другая.gguf', ['D:\\Модели\\Другая.gguf']],
    ]);
  });

  it('keeps every name a file has through a link to a nested folder, beside the overlap rule', () => {
    const realPath = 'D:\\Модели\\Квен\\Квен.gguf';
    const fromRoot = { name: 'Квен/Квен.gguf', path: realPath, folderDepth: 1 };
    const fromFolder = { name: 'Квен.gguf', path: realPath, folderDepth: 0 };
    const fromLink = { name: 'Квен.gguf', path: 'E:\\Ссылка\\Квен.gguf', realPath, folderDepth: 0, sourceIndex: 2 };

    const rootFirst = pickOwnersOnWindows([
      { ...fromRoot, sourceIndex: 0 },
      { ...fromFolder, sourceIndex: 1 },
      fromLink,
    ]);
    const folderFirst = pickOwnersOnWindows([
      { ...fromFolder, sourceIndex: 0 },
      { ...fromRoot, sourceIndex: 1 },
      fromLink,
    ]);

    expect(rootFirst.map((owner) => [owner.name, owner.reachablePaths])).toEqual([
      ['Квен/Квен.gguf', [realPath]],
      ['Квен.gguf', [fromLink.path]],
    ]);
    expect(folderFirst.map((owner) => [owner.name, owner.reachablePaths])).toEqual([
      ['Квен.gguf', [realPath, fromLink.path]],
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
