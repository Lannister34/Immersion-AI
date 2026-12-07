const API_SOURCE = /^apps\/api\/src\/.+\.[cm]?ts$/;
const EXEMPT = [
  /\.test\.[cm]?ts$/,
  /\.d\.[cm]?ts$/,
  /^apps\/api\/src\/test-support\//,
  /^apps\/api\/src\/platform\/storage\//,
];

export function isRawWriteGatedFile(file) {
  return API_SOURCE.test(file) && !EXEMPT.some((pattern) => pattern.test(file));
}
