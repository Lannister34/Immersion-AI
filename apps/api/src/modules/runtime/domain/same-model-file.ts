import path from 'node:path';

function foldWindowsFileNameCase(filePath: string): string {
  return filePath
    .split('')
    .map((codeUnit) => {
      const upperCase = codeUnit.toUpperCase();

      return upperCase.length === 1 && upperCase.toLowerCase() === codeUnit ? upperCase : codeUnit;
    })
    .join('');
}

export function modelFileIdentity(filePath: string, platform: NodeJS.Platform): string {
  if (platform === 'win32') {
    return foldWindowsFileNameCase(path.win32.resolve(filePath));
  }

  return path.posix.resolve(filePath);
}

export function isSameModelFile(left: string, right: string, platform: NodeJS.Platform): boolean {
  return modelFileIdentity(left, platform) === modelFileIdentity(right, platform);
}
