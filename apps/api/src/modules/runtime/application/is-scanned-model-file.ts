import { isSameModelFile } from '../domain/same-model-file.js';
import type { ScannedModelSummary } from './model-scanner.js';

export function isScannedModelFile(model: Pick<ScannedModelSummary, 'reachablePaths'>, filePath: string): boolean {
  return model.reachablePaths.some((reachablePath) => isSameModelFile(reachablePath, filePath, process.platform));
}
