const path = require('node:path');
const { readInstanceSettings } = require('./scripts/instance/read-instance-settings.cjs');

const node = process.execPath;
const projectRoot = __dirname;
const settings = readInstanceSettings(projectRoot);
const processPrefix = settings.instance === null ? 'immersion' : `immersion-${settings.instance}`;

function onlySet(env) {
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== null));
}

module.exports = {
  apps: [
    {
      name: `${processPrefix}-api`,
      cwd: path.resolve(projectRoot, 'apps/api'),
      script: path.resolve(projectRoot, 'apps/api/node_modules/tsx/dist/cli.mjs'),
      args: 'watch src/server.ts',
      interpreter: node,
      watch: false,
      autorestart: true,
      max_restarts: 10,
      env: {
        NODE_ENV: 'development',
        NODE_OPTIONS: '--conditions=source',
        ...onlySet({
          IMMERSION_API_PORT: settings.apiPort,
          IMMERSION_WEB_PORT: settings.webPort,
          IMMERSION_DATA_ROOT: settings.dataRoot,
        }),
      },
    },
    {
      name: `${processPrefix}-web`,
      cwd: path.resolve(projectRoot, 'apps/web'),
      script: path.resolve(projectRoot, 'apps/web/node_modules/vite/bin/vite.js'),
      interpreter: node,
      watch: false,
      autorestart: true,
      max_restarts: 10,
      env: {
        NODE_ENV: 'development',
        ...onlySet({
          IMMERSION_WEB_PORT: settings.webPort,
          IMMERSION_API_PORT: settings.apiPort,
        }),
      },
    },
  ],
};
