import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { REPOSITORY } from './repository-git.mjs';

const INSTANCE_SCRIPTS = path.join(REPOSITORY, 'scripts', 'instance');
const DEV_INSTANCE = 'IMMERSION_INSTANCE=dev\nIMMERSION_API_PORT=4807\nIMMERSION_WEB_PORT=4808\n';
const PM2_STUB = [
  "const fs = require('node:fs');",
  "fs.appendFileSync(process.env.STUB_LOG, process.argv.slice(2).join(' ') + '\\n');",
  "if (process.argv[2] === 'jlist') process.stdout.write(fs.readFileSync(process.env.STUB_JLIST, 'utf8'));",
  'process.exitCode = Number(process.env.STUB_STATUS);',
  '',
].join('\n');
const temporaryRoots = [];

function createCheckout({ withPm2 = true } = {}) {
  const base = mkdtempSync(path.join(tmpdir(), 'immersion-pm2-instance-'));
  temporaryRoots.push(base);
  const root = path.join(base, 'checkout с пробелом');
  mkdirSync(path.join(root, 'scripts', 'instance'), { recursive: true });
  copyFileSync(path.join(REPOSITORY, 'ecosystem.config.cjs'), path.join(root, 'ecosystem.config.cjs'));
  for (const file of readdirSync(INSTANCE_SCRIPTS)) {
    copyFileSync(path.join(INSTANCE_SCRIPTS, file), path.join(root, 'scripts', 'instance', file));
  }
  installFakePm2(withPm2 ? root : base);
  return { base, root };
}

function installFakePm2(folder) {
  const pm2 = path.join(folder, 'node_modules', 'pm2');
  mkdirSync(path.join(pm2, 'bin'), { recursive: true });
  writeFileSync(path.join(pm2, 'package.json'), '{ "name": "pm2", "version": "0.0.0-stub" }\n');
  writeFileSync(path.join(pm2, 'bin', 'pm2'), PM2_STUB);
}

function ecosystemOf(root, cwd) {
  const run = spawnSync(
    process.execPath,
    ['-e', 'process.stdout.write(JSON.stringify(require(process.argv[1])))', path.join(root, 'ecosystem.config.cjs')],
    { cwd, encoding: 'utf8' },
  );
  return { run, apps: run.status === 0 ? JSON.parse(run.stdout).apps : null };
}

function runLauncher({ base, root }, action, registered = []) {
  const log = path.join(base, 'pm2.log');
  const jlist = path.join(base, 'jlist.json');
  writeFileSync(log, '');
  writeFileSync(jlist, `[PM2] Spawning PM2 daemon\n${JSON.stringify(registered)}\n`);
  const env = { ...process.env, STUB_LOG: log, STUB_JLIST: jlist, STUB_STATUS: '0' };
  const run = spawnSync(process.execPath, [path.join(root, 'scripts', 'instance', 'pm2-instance.mjs'), action], {
    cwd: base,
    encoding: 'utf8',
    env,
    timeout: 60_000,
    windowsHide: true,
  });
  const calls = readFileSync(log, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean);
  return { calls, run };
}

function registeredProcess(name, cwd) {
  return { name, pm_id: 0, pm2_env: { pm_cwd: cwd, status: 'online' } };
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { force: true, recursive: true });
  }
});

describe('ecosystem.config.cjs', () => {
  it('keeps the default names and leaves every port to the apps when the checkout has no instance file', () => {
    const checkout = createCheckout();
    const { apps, run } = ecosystemOf(checkout.root, checkout.base);

    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(
      apps.map(({ name, cwd, env }) => ({ name, cwd, env })),
      [
        {
          name: 'immersion-api',
          cwd: path.join(checkout.root, 'apps', 'api'),
          env: { NODE_ENV: 'development', NODE_OPTIONS: '--conditions=source' },
        },
        { name: 'immersion-web', cwd: path.join(checkout.root, 'apps', 'web'), env: { NODE_ENV: 'development' } },
      ],
    );
  });

  it('names the processes after the instance and hands each app the ports and data root it reads', () => {
    const checkout = createCheckout();
    writeFileSync(path.join(checkout.root, 'instance.env'), `${DEV_INSTANCE}IMMERSION_DATA_ROOT=test-data\n`);
    const { apps, run } = ecosystemOf(checkout.root, checkout.base);

    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(
      apps.map(({ name, env }) => ({ name, env })),
      [
        {
          name: 'immersion-dev-api',
          env: {
            NODE_ENV: 'development',
            NODE_OPTIONS: '--conditions=source',
            IMMERSION_API_PORT: '4807',
            IMMERSION_WEB_PORT: '4808',
            IMMERSION_DATA_ROOT: 'test-data',
          },
        },
        {
          name: 'immersion-dev-web',
          env: { NODE_ENV: 'development', IMMERSION_WEB_PORT: '4808', IMMERSION_API_PORT: '4807' },
        },
      ],
    );
  });

  it('refuses to load with an invalid instance file', () => {
    const checkout = createCheckout();
    writeFileSync(path.join(checkout.root, 'instance.env'), 'IMMERSION_INSTANCE=Live\n');
    const { run } = ecosystemOf(checkout.root, checkout.base);

    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /IMMERSION_INSTANCE: must be lowercase/u);
  });
});

describe('pm2-instance.mjs', () => {
  it('starts, stops, restarts and deletes this checkout through its own ecosystem file', () => {
    const checkout = createCheckout();

    for (const action of ['start', 'stop', 'restart', 'delete']) {
      const { calls, run } = runLauncher(checkout, action, [
        registeredProcess('immersion-api', path.join(checkout.root, 'apps', 'api')),
        registeredProcess('other-app', path.join(checkout.base, 'elsewhere')),
      ]);

      assert.equal(run.status, 0, run.stderr);
      assert.deepEqual(calls, ['jlist', `${action} ecosystem.config.cjs`]);
    }
  });

  it('shows the logs of this instance only', () => {
    const checkout = createCheckout();
    writeFileSync(path.join(checkout.root, 'instance.env'), DEV_INSTANCE);
    const { calls, run } = runLauncher(checkout, 'logs');

    assert.equal(run.status, 0, run.stderr);
    assert.equal(calls[0], 'jlist');
    assert.deepEqual(calls.slice(1).sort(), ['logs immersion-dev-api', 'logs immersion-dev-web']);
  });

  it('touches nothing when a process of the same name belongs to another checkout', () => {
    const checkout = createCheckout();
    const live = path.join(checkout.base, 'Immersion AI Live', 'apps', 'web');

    for (const action of ['start', 'stop', 'restart', 'delete', 'logs']) {
      const { calls, run } = runLauncher(checkout, action, [registeredProcess('immersion-web', live)]);

      assert.equal(run.status, 1);
      assert.deepEqual(calls, ['jlist']);
      assert.match(run.stderr, /immersion-web is already registered in PM2 from .*Immersion AI Live/u);
      assert.match(run.stderr, /set IMMERSION_INSTANCE and both ports in .*instance\.env/u);
    }
  });

  it('runs the named instance beside the default one of another checkout', () => {
    const checkout = createCheckout();
    writeFileSync(path.join(checkout.root, 'instance.env'), DEV_INSTANCE);
    const { calls, run } = runLauncher(checkout, 'start', [
      registeredProcess('immersion-api', path.join(checkout.base, 'live', 'apps', 'api')),
      registeredProcess('immersion-web', path.join(checkout.base, 'live', 'apps', 'web')),
    ]);

    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(calls, ['jlist', 'start ecosystem.config.cjs']);
  });

  it('refuses an unknown action and an invalid instance file before calling PM2', () => {
    const checkout = createCheckout();
    const unknown = runLauncher(checkout, 'kill');

    assert.equal(unknown.run.status, 2);
    assert.deepEqual(unknown.calls, []);
    assert.match(
      unknown.run.stderr,
      /Usage: node scripts\/instance\/pm2-instance\.mjs <start\|stop\|restart\|delete\|logs>/u,
    );

    writeFileSync(path.join(checkout.root, 'instance.env'), 'IMMERSION_INSTANCE=dev\n');
    const invalid = runLauncher(checkout, 'start');

    assert.equal(invalid.run.status, 2);
    assert.deepEqual(invalid.calls, []);
    assert.match(invalid.run.stderr, /^Invalid instance settings:/u);
  });

  it('refuses to run when this checkout has no pm2 installed, even with one in a folder above it', () => {
    const checkout = createCheckout({ withPm2: false });
    const { calls, run } = runLauncher(checkout, 'start');

    assert.equal(run.status, 2);
    assert.deepEqual(calls, []);
    assert.match(
      run.stderr,
      /^pm2 is not installed in .*checkout с пробелом.*; run corepack pnpm install there first\n$/u,
    );
  });
});
