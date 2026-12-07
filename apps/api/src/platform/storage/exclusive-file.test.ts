import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCapturingLogger } from '../../test-support/capturing-logger.js';
import { UnsafeRepositoryFileIdError } from './contained-path.js';
import { claimFileName, claimFreeFileName, type FileNameClaim, FileNameUnavailableError } from './exclusive-file.js';
import { fileNameCandidates } from './file-name-candidates.js';

function errnoError(code: string, syscall: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: ${syscall}`), { code });
}

function countingSuffix(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `s${next}`;
  };
}

describe('claimFreeFileName and claimFileName', () => {
  let root = '';
  let directory = '';
  let capture = createCapturingLogger();

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'immersion-exclusive-file-'));
    directory = path.join(root, 'карточки');
    await fs.mkdir(directory);
    capture = createCapturingLogger();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(root, { force: true, recursive: true });
  });

  function claimOf(overrides: Partial<FileNameClaim> = {}): FileNameClaim {
    return {
      candidates: fileNameCandidates('Эля', '.json', countingSuffix(), 3),
      content: '{"name":"Эля"}\n',
      directory,
      logger: capture.logger,
      ...overrides,
    };
  }

  async function seed(fileName: string, content = 'existing'): Promise<void> {
    await fs.writeFile(path.join(directory, fileName), content);
  }

  async function readClaimed(fileName: string): Promise<string> {
    return fs.readFile(path.join(directory, fileName), 'utf8');
  }

  it('claims the first free candidate', async () => {
    await expect(claimFreeFileName(claimOf())).resolves.toBe('Эля.json');
    await expect(readClaimed('Эля.json')).resolves.toBe('{"name":"Эля"}\n');
    expect(await fs.readdir(directory)).toEqual(['Эля.json']);
  });

  it('never replaces an existing file', async () => {
    await seed('Эля.json', 'the first card');

    await expect(claimFreeFileName(claimOf())).resolves.toBe('Эля-s1.json');
    await expect(readClaimed('Эля.json')).resolves.toBe('the first card');
    await expect(readClaimed('Эля-s1.json')).resolves.toBe('{"name":"Эля"}\n');
  });

  it('never replaces an existing file when hard links are unavailable and it copies instead', async () => {
    vi.spyOn(fs, 'link').mockRejectedValue(errnoError('EXDEV', 'link'));
    await seed('Эля.json', 'the first card');

    await expect(claimFreeFileName(claimOf())).resolves.toBe('Эля-s1.json');
    await expect(readClaimed('Эля.json')).resolves.toBe('the first card');
    await expect(readClaimed('Эля-s1.json')).resolves.toBe('{"name":"Эля"}\n');
  });

  it('skips a candidate whose reserved sibling exists', async () => {
    await seed('Эля.png', 'avatar bytes');
    const reservedSiblings = (candidate: string): string[] => [candidate.replace(/\.json$/u, '.png')];

    await expect(claimFreeFileName(claimOf({ reservedSiblings }))).resolves.toBe('Эля-s1.json');
    await expect(readClaimed('Эля.png')).resolves.toBe('avatar bytes');
    await expect(fs.access(path.join(directory, 'Эля.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('fails the claim when a reserved sibling cannot be checked', async () => {
    const realLstat = fs.lstat;
    vi.spyOn(fs, 'lstat').mockImplementation((async (target: string) =>
      path.basename(target) === 'Эля.png'
        ? Promise.reject(errnoError('EACCES', 'lstat'))
        : realLstat(target)) as typeof fs.lstat);
    const reservedSiblings = (candidate: string): string[] => [candidate.replace(/\.json$/u, '.png')];

    await expect(claimFreeFileName(claimOf({ reservedSiblings }))).rejects.toMatchObject({ code: 'EACCES' });
    expect(await fs.readdir(directory)).toEqual([]);
  });

  it('returns null when every candidate is taken', async () => {
    await seed('Эля.json');
    await seed('Эля-s1.json');
    await seed('Эля-s2.json');

    await expect(claimFreeFileName(claimOf())).resolves.toBeNull();
    expect((await fs.readdir(directory)).sort()).toEqual(['Эля-s1.json', 'Эля-s2.json', 'Эля.json'].sort());
  });

  it('creates the directory when it does not exist', async () => {
    const missing = path.join(root, 'worlds', 'вложенная');

    await expect(claimFreeFileName(claimOf({ directory: missing }))).resolves.toBe('Эля.json');
    await expect(fs.readFile(path.join(missing, 'Эля.json'), 'utf8')).resolves.toBe('{"name":"Эля"}\n');
  });

  it.each([
    ['a candidate', { candidates: ['Эля.json', '../outside.json'] }],
    ['a reserved sibling', { reservedSiblings: (): string[] => ['nested/Эля.png'] }],
  ] as const)('rejects %s that is not a plain file name before writing anything', async (_label, overrides) => {
    await expect(claimFreeFileName(claimOf(overrides))).rejects.toBeInstanceOf(UnsafeRepositoryFileIdError);
    expect(await fs.readdir(directory)).toEqual([]);
    expect(await fs.readdir(root)).toEqual(['карточки']);
  });

  it('leaves no temporary file behind on success or failure', async () => {
    await expect(claimFreeFileName(claimOf())).resolves.toBe('Эля.json');
    expect(await fs.readdir(directory)).toEqual(['Эля.json']);

    await seed('Эля-s1.json');
    await seed('Эля-s2.json');
    await expect(claimFreeFileName(claimOf())).resolves.toBeNull();
    expect((await fs.readdir(directory)).sort()).toEqual(['Эля-s1.json', 'Эля-s2.json', 'Эля.json'].sort());

    vi.spyOn(fs, 'link').mockRejectedValue(errnoError('EIO', 'link'));
    await expect(claimFreeFileName(claimOf({ candidates: ['Другая.json'] }))).rejects.toMatchObject({ code: 'EIO' });
    expect((await fs.readdir(directory)).sort()).toEqual(['Эля-s1.json', 'Эля-s2.json', 'Эля.json'].sort());
    expect(capture.lines.filter((line) => line.level === 'warn')).toEqual([]);
  });

  it('warns and leaves the temporary file to the startup sweep when it cannot be removed', async () => {
    vi.spyOn(fs, 'rm').mockRejectedValue(errnoError('EBUSY', 'rm'));

    await expect(claimFreeFileName(claimOf())).resolves.toBe('Эля.json');

    const [warning, ...others] = capture.lines.filter((line) => line.level === 'warn');
    expect(others).toEqual([]);
    expect(warning).toMatchObject({ path: expect.stringContaining(directory) });
    expect(await fs.readdir(directory)).toHaveLength(2);
    await expect(readClaimed('Эля.json')).resolves.toBe('{"name":"Эля"}\n');
  });

  it('two concurrent claims of one name end with two different names', async () => {
    const suffix = countingSuffix();
    const claims = ['первая', 'вторая'].map((text) =>
      claimFreeFileName(claimOf({ candidates: fileNameCandidates('Эля', '.json', suffix, 3), content: text })),
    );

    const names = await Promise.all(claims);

    expect(new Set(names).size).toBe(2);
    expect(names).toContain('Эля.json');
    const contents = await Promise.all(names.map((name) => readClaimed(name ?? '')));
    expect(contents.sort()).toEqual(['вторая', 'первая'].sort());
  });

  it('claimFileName gives the claimed name', async () => {
    await seed('Эля.json');

    await expect(claimFileName(claimOf())).resolves.toBe('Эля-s1.json');
    await expect(readClaimed('Эля-s1.json')).resolves.toBe('{"name":"Эля"}\n');
  });

  it('claimFileName fails with FileNameUnavailableError when every candidate is taken', async () => {
    await seed('Эля.json');
    await seed('Эля-s1.json');
    await seed('Эля-s2.json');

    await expect(claimFileName(claimOf())).rejects.toBeInstanceOf(FileNameUnavailableError);
    await expect(readClaimed('Эля.json')).resolves.toBe('existing');
    expect((await fs.readdir(directory)).sort()).toEqual(['Эля-s1.json', 'Эля-s2.json', 'Эля.json'].sort());
  });
});
