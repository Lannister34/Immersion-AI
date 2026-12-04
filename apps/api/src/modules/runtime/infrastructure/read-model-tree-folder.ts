import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';

import type { ModelTreeEntry, ModelTreeEntryKind } from './model-tree-walk.js';

const OPENDIR_BUFFER_SIZE = 256;

function entryKind(entry: Dirent): ModelTreeEntryKind {
  if (entry.isDirectory()) {
    return 'directory';
  }

  return entry.isFile() ? 'file' : 'other';
}

export async function readModelTreeFolder(folder: string, maxEntries: number): Promise<ModelTreeEntry[] | null> {
  const entries: ModelTreeEntry[] = [];

  try {
    for await (const entry of await fs.opendir(folder, { bufferSize: OPENDIR_BUFFER_SIZE })) {
      if (entries.length >= maxEntries) {
        break;
      }

      entries.push({ name: entry.name, kind: entryKind(entry) });
    }
  } catch {
    return null;
  }

  return entries;
}
