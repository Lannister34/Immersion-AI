import { decodePm2ProcessList, Pm2ProcessListError } from './pm2-process-list.mjs';
import { capturePm2 } from './run-pm2.mjs';

export function readPm2ProcessList(root) {
  const listed = capturePm2(root, ['jlist']);

  if (listed.status !== 0) {
    throw new Pm2ProcessListError(`pm2 jlist exited with ${listed.status}`);
  }

  return decodePm2ProcessList(listed.stdout);
}
