import { filePathIdentity } from '../domain/file-path-identity.js';
import { mayParentSegmentFollowLink } from './may-parent-segment-follow-link.js';
import { realDirectoryPath } from './real-directory-path.js';

export async function directoryIdentity(
  directory: string,
  platform: NodeJS.Platform,
  onUnresolved: (error: unknown) => void,
): Promise<string> {
  let realPath: string | null = null;

  try {
    realPath = await realDirectoryPath(directory);
  } catch (error) {
    onUnresolved(error);
  }

  if (realPath === null && mayParentSegmentFollowLink(directory, platform)) {
    return directory;
  }

  return filePathIdentity(realPath ?? directory, platform);
}
