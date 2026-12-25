import { filePathIdentity } from './file-path-identity.js';

export function isSameModelFile(left: string, right: string, platform: NodeJS.Platform): boolean {
  return filePathIdentity(left, platform) === filePathIdentity(right, platform);
}
