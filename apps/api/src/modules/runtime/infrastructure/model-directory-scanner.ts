import fs from 'node:fs/promises';
import path from 'node:path';

import type { RuntimeModelsDirStatus } from '@immersion/contracts/runtime';

import type { Clock } from '../../../platform/clock/clock.js';
import { errnoCodeOf } from '../../../platform/errno.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import type { ModelScanner, RuntimeModelScanResult, ScannedModelSummary } from '../application/model-scanner.js';
import { pickModelFileOwners } from '../domain/model-file-ownership.js';
import { modelFileIdentity } from '../domain/same-model-file.js';
import { pairVisionProjectors, type ScannedGgufFile } from '../domain/vision-projector-pairing.js';
import { directoryIdentity } from './directory-identity.js';
import {
  type ModelTreeTruncation,
  type ModelTreeWalkLimits,
  type WalkedGgufFile,
  walkModelTree,
} from './model-tree-walk.js';
import { readModelTreeFolder } from './read-model-tree-folder.js';

const MODEL_SCAN_TTL_MS = 3_000;
const MODEL_TREE_WALK_LIMITS: ModelTreeWalkLimits = { maxFolderDepth: 6, maxEntries: 10_000 };

export interface ModelDirectoryScannerOptions {
  readonly clock: Clock;
  readonly logger: Pick<LogPort, 'warn'>;
}

interface ModelScanCacheEntry {
  readonly key: string;
  readonly scan: Promise<RuntimeModelScanResult>;
  expiresAt: number | null;
}

interface ScannedModelFile extends Omit<ScannedModelSummary, 'visionProjectorPath'>, ScannedGgufFile {}

interface ModelFileCandidate extends WalkedGgufFile {
  readonly identity: string;
  readonly realIdentity: string;
  readonly sourceDirectory: string;
  readonly sourceIndex: number;
}

interface TruncatedModelsDir {
  readonly directory: string;
  readonly truncations: readonly ModelTreeTruncation[];
}

interface UnresolvedModelsDir {
  readonly directory: string;
  readonly code: string | null;
}

interface ModelDirectoriesScan {
  readonly result: RuntimeModelScanResult;
  readonly truncated: readonly TruncatedModelsDir[];
  readonly unresolved: readonly UnresolvedModelsDir[];
}

async function statFileSize(filePath: string) {
  try {
    return (await fs.stat(filePath)).size;
  } catch {
    return null;
  }
}

function toModelSummaries(files: ScannedModelFile[]): ScannedModelSummary[] {
  return pairVisionProjectors(files)
    .map(({ containingDirectory: _containingDirectory, ...model }): ScannedModelSummary => model)
    .sort((left, right) => left.name.localeCompare(right.name));
}

async function scanModels(modelsDirs: readonly string[]): Promise<ModelDirectoriesScan> {
  const directories: RuntimeModelsDirStatus[] = [];
  const truncated: TruncatedModelsDir[] = [];
  const unresolved: UnresolvedModelsDir[] = [];
  const candidates: ModelFileCandidate[] = [];

  for (const [sourceIndex, modelsDir] of modelsDirs.entries()) {
    const walk = await walkModelTree(modelsDir, readModelTreeFolder, MODEL_TREE_WALK_LIMITS);
    directories.push({ path: modelsDir, exists: walk.exists });

    if (walk.truncations.length > 0) {
      truncated.push({ directory: modelsDir, truncations: walk.truncations });
    }

    if (!walk.exists) {
      continue;
    }

    const realFolderIdentity = await directoryIdentity(modelsDir, process.platform, (error) =>
      unresolved.push({ directory: modelsDir, code: errnoCodeOf(error) }),
    );

    for (const file of walk.files) {
      candidates.push({
        ...file,
        identity: modelFileIdentity(file.path, process.platform),
        realIdentity: modelFileIdentity(path.join(realFolderIdentity, file.name), process.platform),
        sourceDirectory: modelsDir,
        sourceIndex,
      });
    }
  }

  const files: ScannedModelFile[] = [];

  for (const file of pickModelFileOwners(candidates)) {
    const size = await statFileSize(file.path);

    if (size !== null) {
      files.push({
        name: file.name,
        path: file.path,
        reachablePaths: file.reachablePaths,
        size,
        sourceDirectory: file.sourceDirectory,
        containingDirectory: file.containingDirectory,
      });
    }
  }

  return { result: { directories, models: toModelSummaries(files) }, truncated, unresolved };
}

export class ModelDirectoryScanner implements ModelScanner {
  private readonly clock: Clock;
  private readonly logger: Pick<LogPort, 'warn'>;
  private cache: ModelScanCacheEntry | null = null;
  private readonly lastReported = new Map<string, string>();

  constructor({ clock, logger }: ModelDirectoryScannerOptions) {
    this.clock = clock;
    this.logger = logger;
  }

  scan(modelsDirs: readonly string[]): Promise<RuntimeModelScanResult> {
    const key = modelsDirs.join('|');

    if (this.cache?.key === key && this.isFresh(this.cache)) {
      return this.cache.scan;
    }

    const entry: ModelScanCacheEntry = { key, scan: this.walkAndReport(modelsDirs), expiresAt: null };
    this.cache = entry;
    entry.scan.then(
      () => {
        entry.expiresAt = this.clock.now().getTime() + MODEL_SCAN_TTL_MS;
      },
      () => {
        if (this.cache === entry) this.cache = null;
      },
    );

    return entry.scan;
  }

  invalidate(): void {
    this.cache = null;
  }

  private isFresh({ expiresAt }: ModelScanCacheEntry): boolean {
    return expiresAt === null || expiresAt > this.clock.now().getTime();
  }

  private async walkAndReport(modelsDirs: readonly string[]): Promise<RuntimeModelScanResult> {
    const { result: scan, truncated, unresolved } = await scanModels(modelsDirs);
    this.warnOnChange(
      truncated,
      { truncated, limits: MODEL_TREE_WALK_LIMITS },
      'model-scan: skipped part of the models directories',
    );
    this.warnOnChange(
      unresolved,
      { unresolved },
      'model-scan: could not resolve the real path of a models directory; its models may be listed twice',
    );

    return scan;
  }

  private warnOnChange(problems: readonly unknown[], context: Record<string, unknown>, message: string): void {
    const signature = JSON.stringify(problems);

    if (signature === this.lastReported.get(message)) {
      return;
    }

    this.lastReported.set(message, signature);

    if (problems.length > 0) {
      this.logger.warn(context, message);
    }
  }
}
