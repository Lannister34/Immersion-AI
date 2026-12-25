import fs from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { copyDirectory } from './copy-directory.js';
import { textBytes } from './text-bytes.js';
import { useTemporaryDataRoot } from './use-temporary-data-root.js';

describe('copyDirectory', () => {
  const dataRoot = useTemporaryDataRoot();

  it('copies nested files byte for byte between folders named outside ASCII', async () => {
    const source = path.join(dataRoot(), 'источник 🌫️');
    const target = path.join(dataRoot(), 'проект', 'копия 🌫️');
    const bytes = textBytes('Ингрид', Uint8Array.of(0, 0xff, 0x0a));
    await fs.mkdir(path.join(source, 'вложенная', 'пустая'), { recursive: true });
    await fs.writeFile(path.join(source, 'вложенная', 'заметка.bin'), bytes);
    await fs.writeFile(path.join(source, 'user-settings.json'), '{}\n');

    copyDirectory(source, target);

    expect((await fs.readdir(target, { recursive: true })).sort()).toEqual(
      (await fs.readdir(source, { recursive: true })).sort(),
    );
    expect(new Uint8Array(await fs.readFile(path.join(target, 'вложенная', 'заметка.bin')))).toEqual(bytes);
    expect(await fs.readFile(path.join(target, 'user-settings.json'), 'utf8')).toBe('{}\n');
  });

  it('gives a copy whose edits never reach the source', async () => {
    const source = path.join(dataRoot(), 'source');
    const target = path.join(dataRoot(), 'target');
    await fs.mkdir(source);
    await fs.writeFile(path.join(source, 'card.json'), 'before');

    copyDirectory(source, target);
    await fs.writeFile(path.join(target, 'card.json'), 'after');

    expect(await fs.readFile(path.join(source, 'card.json'), 'utf8')).toBe('before');
  });

  it('fails when the source is missing instead of handing the test an empty copy', () => {
    expect(() => copyDirectory(path.join(dataRoot(), 'missing'), path.join(dataRoot(), 'target'))).toThrow(
      expect.objectContaining({ code: 'ENOENT' }),
    );
  });
});
