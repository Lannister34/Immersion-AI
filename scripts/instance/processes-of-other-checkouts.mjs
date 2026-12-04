import path from 'node:path';

function isSameDirectory(left, right, pathApi) {
  return pathApi.relative(pathApi.resolve(left), pathApi.resolve(right)) === '';
}

export function processesOfOtherCheckouts(apps, registered, pathApi = path) {
  return registered.filter(({ name, cwd }) =>
    apps.some((app) => app.name === name && (cwd === null || !isSameDirectory(cwd, app.cwd, pathApi))),
  );
}
