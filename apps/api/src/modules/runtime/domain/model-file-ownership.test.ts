import { describe, expect, it } from 'vitest';

import { pickModelFileOwners } from './model-file-ownership.js';
import { modelFileIdentity } from './same-model-file.js';

function identifyOnWindows(filePath: string): string {
  return modelFileIdentity(filePath, 'win32');
}

describe('pickModelFileOwners', () => {
  it('keeps a file inside an explicitly configured model folder under that folder, even when its root comes first', () => {
    const owners = pickModelFileOwners(
      [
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
      ],
      identifyOnWindows,
    );

    expect(owners.map((owner) => owner.name)).toEqual(['cydonia.gguf']);
  });

  it('keeps the first configured folder that a single-level scan already reached, as before recursion', () => {
    const owners = pickModelFileOwners(
      [
        { name: 'qwen/qwen.gguf', path: 'D:\\models\\qwen\\qwen.gguf', folderDepth: 1, sourceIndex: 0 },
        { name: 'qwen.gguf', path: 'D:\\models\\qwen\\qwen.gguf', folderDepth: 0, sourceIndex: 1 },
      ],
      identifyOnWindows,
    );

    expect(owners.map((owner) => owner.name)).toEqual(['qwen/qwen.gguf']);
  });

  it('gives a file only a recursive scan reaches to the first configured folder that holds it', () => {
    const owners = pickModelFileOwners(
      [
        { name: 'b/c/deep.gguf', path: 'D:\\models\\a\\b\\c\\deep.gguf', folderDepth: 3, sourceIndex: 1 },
        { name: 'a/b/c/deep.gguf', path: 'D:\\models\\a\\b\\c\\deep.gguf', folderDepth: 3, sourceIndex: 0 },
        { name: 'c/deep.gguf', path: 'D:\\models\\a\\b\\c\\deep.gguf', folderDepth: 2, sourceIndex: 2 },
      ],
      identifyOnWindows,
    );

    expect(owners.map((owner) => owner.name)).toEqual(['a/b/c/deep.gguf']);
  });

  it('treats configured folders spelled in another letter case as the same files on Windows', () => {
    const owners = pickModelFileOwners(
      [
        { name: 'Модель.gguf', path: 'd:\\модели\\Модель.gguf', folderDepth: 0, sourceIndex: 0 },
        { name: 'Модель.gguf', path: 'D:\\Модели\\Модель.gguf', folderDepth: 0, sourceIndex: 1 },
      ],
      identifyOnWindows,
    );

    expect(owners).toEqual([{ name: 'Модель.gguf', path: 'd:\\модели\\Модель.gguf', folderDepth: 0, sourceIndex: 0 }]);
  });

  it('keeps files that share a name in different folders apart', () => {
    const owners = pickModelFileOwners(
      [
        { name: 'model.gguf', path: 'D:\\models\\model.gguf', folderDepth: 0, sourceIndex: 0 },
        { name: 'a/model.gguf', path: 'D:\\models\\a\\model.gguf', folderDepth: 1, sourceIndex: 0 },
      ],
      identifyOnWindows,
    );

    expect(owners.map((owner) => owner.name)).toEqual(['model.gguf', 'a/model.gguf']);
  });
});
