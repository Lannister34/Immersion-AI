import path from 'node:path';

import { isGgufFileName } from '../domain/gguf-file-name.js';
import { SINGLE_LEVEL_SCAN_DEPTH } from '../domain/model-file-ownership.js';

export type ModelTreeEntryKind = 'directory' | 'file' | 'other';

export interface ModelTreeEntry {
  readonly name: string;
  readonly kind: ModelTreeEntryKind;
}

export type ReadModelTreeFolder = (folder: string, maxEntries: number) => Promise<readonly ModelTreeEntry[] | null>;

export interface ModelTreeWalkLimits {
  readonly maxFolderDepth: number;
  readonly maxEntries: number;
}

export type ModelTreeTruncation = 'folder-depth' | 'entry-count' | 'unreadable-folder';

export interface WalkedGgufFile {
  readonly name: string;
  readonly path: string;
  readonly containingDirectory: string;
  readonly folderDepth: number;
}

export interface ModelTreeWalk {
  readonly exists: boolean;
  readonly files: WalkedGgufFile[];
  readonly truncations: ModelTreeTruncation[];
}

interface PendingFolder {
  readonly path: string;
  readonly segments: readonly string[];
  readonly depth: number;
}

function byName(left: ModelTreeEntry, right: ModelTreeEntry): number {
  if (left.name === right.name) {
    return 0;
  }

  return left.name < right.name ? -1 : 1;
}

function isSkippedDotFolder(name: string, parentDepth: number): boolean {
  return parentDepth >= SINGLE_LEVEL_SCAN_DEPTH && name.startsWith('.');
}

export async function walkModelTree(
  root: string,
  readFolder: ReadModelTreeFolder,
  limits: ModelTreeWalkLimits,
): Promise<ModelTreeWalk> {
  const files: WalkedGgufFile[] = [];
  const truncations = new Set<ModelTreeTruncation>();
  const pending: PendingFolder[] = [{ path: root, segments: [], depth: 0 }];
  let exists = true;
  let visitedEntries = 0;

  for (let next = 0; next < pending.length; next += 1) {
    const folder = pending[next];

    if (folder === undefined) {
      break;
    }

    if (visitedEntries >= limits.maxEntries) {
      truncations.add('entry-count');
      break;
    }

    const remainingEntries = limits.maxEntries - visitedEntries;
    const entries = await readFolder(folder.path, remainingEntries + 1);

    if (entries === null) {
      if (folder.depth === 0) {
        exists = false;
      } else {
        truncations.add('unreadable-folder');
      }

      continue;
    }

    const visited = [...entries].sort(byName).slice(0, remainingEntries);
    visitedEntries += visited.length;

    if (visited.length < entries.length) {
      truncations.add('entry-count');
    }

    for (const entry of visited) {
      const entryPath = path.join(folder.path, entry.name);

      if (entry.kind === 'file' && isGgufFileName(entry.name)) {
        files.push({
          name: [...folder.segments, entry.name].join('/'),
          path: entryPath,
          containingDirectory: folder.path,
          folderDepth: folder.depth,
        });
      } else if (entry.kind === 'directory' && !isSkippedDotFolder(entry.name, folder.depth)) {
        if (folder.depth >= limits.maxFolderDepth) {
          truncations.add('folder-depth');
        } else {
          pending.push({ path: entryPath, segments: [...folder.segments, entry.name], depth: folder.depth + 1 });
        }
      }
    }
  }

  return { exists, files, truncations: [...truncations] };
}
