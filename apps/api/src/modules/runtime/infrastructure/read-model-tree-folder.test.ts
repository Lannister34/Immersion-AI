import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readModelTreeFolder } from './read-model-tree-folder.js';

describe('readModelTreeFolder', () => {
  let root = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'immersion-model-folder-'));
  });

  afterEach(async () => {
    await fs.rm(root, { force: true, recursive: true });
  });

  it('lists folders, files and a junction, which is neither a folder nor a file', async () => {
    await fs.mkdir(path.join(root, 'Автор моделей'));
    await fs.writeFile(path.join(root, 'model.gguf'), 'gguf');
    await fs.symlink(path.join(root, 'Автор моделей'), path.join(root, 'link'), 'junction');

    const entries = await readModelTreeFolder(root, 10);

    expect(entries?.sort((left, right) => (left.name < right.name ? -1 : 1))).toEqual([
      { name: 'link', kind: 'other' },
      { name: 'model.gguf', kind: 'file' },
      { name: 'Автор моделей', kind: 'directory' },
    ]);
  });

  it('stops reading after the requested number of entries', async () => {
    await Promise.all(['a', 'b', 'c', 'd'].map((name) => fs.writeFile(path.join(root, `${name}.gguf`), 'gguf')));

    await expect(readModelTreeFolder(root, 2)).resolves.toHaveLength(2);
  });

  it('reads a missing folder as null', async () => {
    await expect(readModelTreeFolder(path.join(root, 'нет'), 10)).resolves.toBeNull();
  });
});
