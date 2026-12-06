import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { otherCheckoutRefusal } from './other-checkout-refusal.mjs';
import { Pm2InstanceUsageError, parsePm2InstanceAction } from './pm2-instance-arguments.mjs';
import { ECOSYSTEM_FILE, pm2InstanceCommands } from './pm2-instance-commands.mjs';
import { Pm2ProcessListError } from './pm2-process-list.mjs';
import { processesOfOtherCheckouts } from './processes-of-other-checkouts.mjs';
import { readPm2ProcessList } from './read-pm2-process-list.mjs';
import { Pm2NotInstalledError, runPm2Together } from './run-pm2.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);
const { INSTANCE_FILE_NAME, InstanceSettingsError } = require('./instance-settings.cjs');

try {
  const action = parsePm2InstanceAction(process.argv.slice(2));
  const apps = require(path.join(root, ECOSYSTEM_FILE)).apps.map(({ name, cwd }) => ({ name, cwd }));
  const foreign = processesOfOtherCheckouts(apps, readPm2ProcessList(root));

  if (foreign.length > 0) {
    for (const line of otherCheckoutRefusal(foreign, path.join(root, INSTANCE_FILE_NAME))) {
      process.stderr.write(`${line}\n`);
    }
    process.exitCode = 1;
  } else {
    process.exitCode = await runPm2Together(root, pm2InstanceCommands(action, apps));
  }
} catch (error) {
  const expected =
    error instanceof Pm2InstanceUsageError ||
    error instanceof InstanceSettingsError ||
    error instanceof Pm2ProcessListError ||
    error instanceof Pm2NotInstalledError;
  process.stderr.write(`${expected ? error.message : String(error?.stack ?? error)}\n`);
  process.exitCode = 2;
}
