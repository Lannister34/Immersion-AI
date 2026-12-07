import { isTestFile } from './test-file.mjs';

const PACKAGE_SOURCE = /^packages\/([^/]+)\/src\//;

export function packageLocationOf(file) {
  const match = PACKAGE_SOURCE.exec(file);
  if (match === null) return null;
  return { file, package: match[1], root: `packages/${match[1]}/`, isTest: isTestFile(file) };
}
