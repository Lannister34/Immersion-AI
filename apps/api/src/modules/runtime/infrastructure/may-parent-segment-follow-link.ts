export function mayParentSegmentFollowLink(directory: string, platform: NodeJS.Platform): boolean {
  return platform !== 'win32' && directory.split('/').includes('..');
}
