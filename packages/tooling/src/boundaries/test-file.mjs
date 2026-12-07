const TEST_FILE = /\.test\.tsx?$/;

export function isTestFile(file) {
  return TEST_FILE.test(file);
}
