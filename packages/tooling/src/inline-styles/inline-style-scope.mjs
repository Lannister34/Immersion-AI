const WEB_COMPONENT_SOURCE = /^apps\/web\/src\/.+\.tsx$/;

export function isInlineStyleGatedFile(file) {
  return WEB_COMPONENT_SOURCE.test(file);
}
