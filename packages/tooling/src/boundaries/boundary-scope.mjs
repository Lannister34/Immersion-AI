const GATED_DIRECTORY = /^(?:(?:apps|packages)\/[^/]+\/src|apps\/web\/dev-server|apps\/web\/tests)\//;
const TYPESCRIPT_FILE = /\.tsx?$/;
const DECLARATION_FILE = /\.d\.ts$/;
const PACKAGE_MANIFEST = /^packages\/([^/]+)\/package\.json$/;

export function isBoundaryGatedFile(file) {
  return GATED_DIRECTORY.test(file) && TYPESCRIPT_FILE.test(file) && !DECLARATION_FILE.test(file);
}

export function isPackageManifest(file) {
  return PACKAGE_MANIFEST.test(file);
}
