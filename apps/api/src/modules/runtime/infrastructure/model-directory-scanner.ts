import fs from 'node:fs/promises';

import type { RuntimeModelsDirStatus } from '@immersion/contracts/runtime';

import type { Clock } from '../../../platform/clock/clock.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import type { ModelScanner, RuntimeModelScanResult, ScannedModelSummary } from '../application/model-scanner.js';
import { pickModelFileOwners } from '../domain/model-file-ownership.js';
import { modelFileIdentity } from '../domain/same-model-file.js';
import { pairVisionProjectors, type ScannedGgufFile } from '../domain/vision-projector-pairing.js';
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
  expiresAt: number;
  key: string;
  scan: RuntimeModelScanResult;
}

interface ScannedModelFile extends Omit<ScannedModelSummary, 'visionProjectorPath'>, ScannedGgufFile {}

interface ModelFileCandidate extends WalkedGgufFile {
  readonly sourceDirectory: string;
  readonly sourceIndex: number;
}

interface TruncatedModelsDir {
  readonly directory: string;
  readonly truncations: readonly ModelTreeTruncation[];
}

interface ModelDirectoriesScan {
  readonly result: RuntimeModelScanResult;
  readonly truncated: readonly TruncatedModelsDir[];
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
  const candidates: ModelFileCandidate[] = [];

  for (const [sourceIndex, modelsDir] of modelsDirs.entries()) {
    const walk = await walkModelTree(modelsDir, readModelTreeFolder, MODEL_TREE_WALK_LIMITS);
    directories.push({ path: modelsDir, exists: walk.exists });

    if (walk.truncations.length > 0) {
      truncated.push({ directory: modelsDir, truncations: walk.truncations });
    }

    for (const file of walk.files) {
      candidates.push({ ...file, sourceDirectory: modelsDir, sourceIndex });
    }
  }

  const files: ScannedModelFile[] = [];

  for (const file of pickModelFileOwners(candidates, (filePath) => modelFileIdentity(filePath, process.platform))) {
    const size = await statFileSize(file.path);

    if (size !== null) {
      files.push({
        name: file.name,
        path: file.path,
        size,
        sourceDirectory: file.sourceDirectory,
        containingDirectory: file.containingDirectory,
      });
    }
  }

  return { result: { directories, models: toModelSummaries(files) }, truncated };
}

export class ModelDirectoryScanner implements ModelScanner {
  private readonly clock: Clock;
  private readonly logger: Pick<LogPort, 'warn'>;
  private cache: ModelScanCacheEntry | null = null;
  private lastReportedTruncation = '';

  constructor({ clock, logger }: ModelDirectoryScannerOptions) {
    this.clock = clock;
    this.logger = logger;
  }

  async scan(modelsDirs: readonly string[]): Promise<RuntimeModelScanResult> {
    const key = modelsDirs.join('|');
    const now = this.clock.now().getTime();

    if (this.cache && this.cache.key === key && this.cache.expiresAt > now) {
      return this.cache.scan;
    }

    const { result: scan, truncated } = await scanModels(modelsDirs);
    this.reportTruncation(truncated);

    this.cache = {
      expiresAt: now + MODEL_SCAN_TTL_MS,
      key,
      scan,
    };

    return scan;
  }

  invalidate(): void {
    this.cache = null;
  }

  private reportTruncation(truncated: readonly TruncatedModelsDir[]): void {
    const signature = JSON.stringify(truncated);

    if (signature === this.lastReportedTruncation) {
      return;
    }

    this.lastReportedTruncation = signature;

    if (truncated.length > 0) {
      this.logger.warn(
        { truncated, limits: MODEL_TREE_WALK_LIMITS },
        'model-scan: skipped part of the models directories',
      );
    }
  }
}
