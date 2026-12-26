import type { PathLike, StatOptions } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { vi } from 'vitest';

function isNamed(target: PathLike, fileName: string): boolean {
  return path.basename(String(target)) === fileName;
}

function refusal(operation: string, fileName: string, code: string): Promise<never> {
  return Promise.reject(Object.assign(new Error(`${code}: ${operation} '${fileName}'`), { code }));
}

export function failFileStatOf(fileName: string, code: string): void {
  const realStat = fs.stat;
  vi.spyOn(fs, 'stat').mockImplementation(((target: PathLike, options?: StatOptions) =>
    isNamed(target, fileName) ? refusal('stat', fileName, code) : realStat(target, options)) as typeof fs.stat);
}

export function failFileRemovalOf(fileName: string, code: string): void {
  const realUnlink = fs.unlink;
  vi.spyOn(fs, 'unlink').mockImplementation((target) =>
    isNamed(target, fileName) ? refusal('unlink', fileName, code) : realUnlink(target),
  );
}

export function failAtomicWriteTo(fileName: string, code: string): void {
  const realRename = fs.rename;
  vi.spyOn(fs, 'rename').mockImplementation((from, to) =>
    isNamed(to, fileName) ? refusal('rename', fileName, code) : realRename(from, to),
  );
}

export function failHardLinkTo(fileName: string, code: string): void {
  const realLink = fs.link;
  vi.spyOn(fs, 'link').mockImplementation((existing, target) =>
    isNamed(target, fileName) ? refusal('link', fileName, code) : realLink(existing, target),
  );
}
