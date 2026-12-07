import { API_LAYERS, API_SOURCE_ROOT } from './boundary-config.mjs';
import { isTestFile } from './test-file.mjs';

const MODULE_FILE = /^modules\/([^/]+)\/(.+)$/;

export function apiLocationOf(file) {
  if (file === null || !file.startsWith(API_SOURCE_ROOT)) return null;
  const relative = file.slice(API_SOURCE_ROOT.length);
  const module = MODULE_FILE.exec(relative);
  return {
    file,
    relative,
    module: module?.[1] ?? null,
    isModuleIndex: module?.[2] === 'index.ts',
    isTest: isTestFile(relative),
    layer: API_LAYERS.find(({ matches }) => matches(relative)) ?? null,
  };
}
