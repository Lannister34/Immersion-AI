import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { type ModelTreeEntry, type ReadModelTreeFolder, walkModelTree } from './model-tree-walk.js';

const ROOT = path.join(path.sep, 'models');
const WIDE_LIMITS = { maxFolderDepth: 6, maxEntries: 10_000 };

function folder(...segments: string[]): string {
  return path.join(ROOT, ...segments);
}

function file(name: string): ModelTreeEntry {
  return { name, kind: 'file' };
}

function directory(name: string): ModelTreeEntry {
  return { name, kind: 'directory' };
}

function treeReader(tree: Record<string, readonly ModelTreeEntry[] | null>): {
  readFolder: ReadModelTreeFolder;
  read: string[];
} {
  const read: string[] = [];

  return {
    read,
    readFolder: (target) => {
      read.push(target);

      return Promise.resolve(tree[target] ?? null);
    },
  };
}

describe('walkModelTree', () => {
  it('names each file by its path below the root with forward slashes', async () => {
    const { readFolder } = treeReader({
      [folder()]: [file('flat.gguf'), directory('TheDrummer')],
      [folder('TheDrummer')]: [directory('Cydonia 24B')],
      [folder('TheDrummer', 'Cydonia 24B')]: [file('Cydonia-24B.Q4_K_M.gguf')],
    });

    const walk = await walkModelTree(ROOT, readFolder, WIDE_LIMITS);

    expect(walk).toEqual({
      exists: true,
      truncations: [],
      files: [
        { name: 'flat.gguf', path: folder('flat.gguf'), containingDirectory: folder(), folderDepth: 0 },
        {
          name: 'TheDrummer/Cydonia 24B/Cydonia-24B.Q4_K_M.gguf',
          path: folder('TheDrummer', 'Cydonia 24B', 'Cydonia-24B.Q4_K_M.gguf'),
          containingDirectory: folder('TheDrummer', 'Cydonia 24B'),
          folderDepth: 2,
        },
      ],
    });
  });

  it('lists only .gguf files and never descends into links or other entries', async () => {
    const { readFolder, read } = treeReader({
      [folder()]: [file('notes.txt'), file('model.gguf.part'), { name: 'linked', kind: 'other' }, file('.hidden.gguf')],
    });

    const walk = await walkModelTree(ROOT, readFolder, WIDE_LIMITS);

    expect(walk.files.map((found) => found.name)).toEqual(['.hidden.gguf']);
    expect(read).toEqual([folder()]);
  });

  it('lists a .gguf file whatever the letter case of its extension, under the name the folder holds', async () => {
    const { readFolder } = treeReader({ [folder()]: [file('Модель.GGUF'), file('Модель-2.Gguf')] });

    const walk = await walkModelTree(ROOT, readFolder, WIDE_LIMITS);

    expect(walk.files.map((found) => found.name)).toEqual(['Модель-2.Gguf', 'Модель.GGUF']);
  });

  it('reads a dot-folder directly below the root but skips dot-folders deeper down', async () => {
    const { readFolder, read } = treeReader({
      [folder()]: [directory('.staging'), directory('author')],
      [folder('.staging')]: [file('staged.gguf')],
      [folder('author')]: [directory('.cache'), file('model.gguf')],
    });

    const walk = await walkModelTree(ROOT, readFolder, WIDE_LIMITS);

    expect(walk.files.map((found) => found.name)).toEqual(['.staging/staged.gguf', 'author/model.gguf']);
    expect(read).not.toContain(folder('author', '.cache'));
  });

  it('asks the reader for one entry more than the budget left, so it can tell a full folder from a cut one', async () => {
    const limitsAsked: number[] = [];
    const readFolder: ReadModelTreeFolder = (_target, maxEntries) => {
      limitsAsked.push(maxEntries);

      return Promise.resolve([file('a.gguf'), file('b.gguf'), file('c.gguf')].slice(0, maxEntries));
    };

    const walk = await walkModelTree(ROOT, readFolder, { maxFolderDepth: 6, maxEntries: 2 });

    expect(limitsAsked).toEqual([3]);
    expect(walk.files.map((found) => found.name)).toEqual(['a.gguf', 'b.gguf']);
    expect(walk.truncations).toEqual(['entry-count']);
  });

  it('reads folders down to the depth limit and reports the deeper ones it skipped', async () => {
    const { readFolder, read } = treeReader({
      [folder()]: [directory('a')],
      [folder('a')]: [directory('b'), file('one.gguf')],
      [folder('a', 'b')]: [directory('c'), file('two.gguf')],
      [folder('a', 'b', 'c')]: [file('three.gguf')],
    });

    const walk = await walkModelTree(ROOT, readFolder, { maxFolderDepth: 2, maxEntries: 100 });

    expect(walk.files.map((found) => found.name)).toEqual(['a/one.gguf', 'a/b/two.gguf']);
    expect(walk.truncations).toEqual(['folder-depth']);
    expect(read).not.toContain(folder('a', 'b', 'c'));
  });

  it('stops after the entry budget, keeping the shallower folders it reached first', async () => {
    const { readFolder } = treeReader({
      [folder()]: [directory('z-deep'), file('a.gguf'), file('b.gguf')],
      [folder('z-deep')]: [file('c.gguf'), file('d.gguf')],
    });

    const walk = await walkModelTree(ROOT, readFolder, { maxFolderDepth: 6, maxEntries: 4 });

    expect(walk.files.map((found) => found.name)).toEqual(['a.gguf', 'b.gguf', 'z-deep/c.gguf']);
    expect(walk.truncations).toEqual(['entry-count']);
  });

  it('reports the budget as hit when folders are still waiting after it is spent', async () => {
    const { readFolder, read } = treeReader({
      [folder()]: [directory('a'), file('x.gguf')],
      [folder('a')]: [file('y.gguf')],
    });

    const walk = await walkModelTree(ROOT, readFolder, { maxFolderDepth: 6, maxEntries: 2 });

    expect(walk.files.map((found) => found.name)).toEqual(['x.gguf']);
    expect(walk.truncations).toEqual(['entry-count']);
    expect(read).toEqual([folder()]);
  });

  it('skips an unreadable subfolder and keeps scanning its siblings', async () => {
    const { readFolder } = treeReader({
      [folder()]: [directory('locked'), directory('open')],
      [folder('locked')]: null,
      [folder('open')]: [file('model.gguf')],
    });

    const walk = await walkModelTree(ROOT, readFolder, WIDE_LIMITS);

    expect(walk.exists).toBe(true);
    expect(walk.files.map((found) => found.name)).toEqual(['open/model.gguf']);
    expect(walk.truncations).toEqual(['unreadable-folder']);
  });

  it('reports a root it cannot read as missing rather than truncated', async () => {
    const { readFolder } = treeReader({});

    await expect(walkModelTree(ROOT, readFolder, WIDE_LIMITS)).resolves.toEqual({
      exists: false,
      files: [],
      truncations: [],
    });
  });
});
