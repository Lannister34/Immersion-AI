import path from 'node:path';

import type { RuntimeConfigSnapshot } from '@immersion/contracts/runtime';

import type { ModelScanner, RuntimeModelScanResult } from './model-scanner.js';
import type { RuntimeConfigRepository } from './runtime-config-repository.js';

export interface ScanConfiguredModelsDependencies {
  readonly dataRoot: string;
  readonly modelScanner: Pick<ModelScanner, 'scan'>;
  readonly runtimeConfig: Pick<RuntimeConfigRepository, 'read'>;
}

export interface ConfiguredModelsScan {
  readonly config: RuntimeConfigSnapshot;
  readonly scan: RuntimeModelScanResult;
}

export async function scanConfiguredModels({
  dataRoot,
  modelScanner,
  runtimeConfig,
}: ScanConfiguredModelsDependencies): Promise<ConfiguredModelsScan> {
  const stored = runtimeConfig.read();
  const modelsDirs = stored.modelsDirs.map((directory) =>
    path.isAbsolute(directory) ? directory : path.resolve(dataRoot, directory),
  );

  return { config: { ...stored, modelsDirs }, scan: await modelScanner.scan(modelsDirs) };
}
