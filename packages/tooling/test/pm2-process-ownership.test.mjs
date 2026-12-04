import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { decodePm2ProcessList, Pm2ProcessListError } from '../../../scripts/instance/pm2-process-list.mjs';
import { processesOfOtherCheckouts } from '../../../scripts/instance/processes-of-other-checkouts.mjs';

const DEV_CHECKOUT_API = 'D:\\Neuro\\Immersion AI\\apps\\api';
const LIVE_CHECKOUT_API = 'D:\\Neuro\\Immersion AI Live\\apps\\api';

describe('PM2 process list', () => {
  it('reads each name and working folder from the JSON line after any daemon notices', () => {
    const output = [
      '[PM2] Spawning PM2 daemon with pm2_home=C:\\Users\\me\\.pm2',
      '[PM2] PM2 Successfully daemonized',
      JSON.stringify([
        { name: 'immersion-api', pm2_env: { pm_cwd: LIVE_CHECKOUT_API, IMMERSION_API_PORT: '4787' } },
        { name: 'detached', pm2_env: {} },
      ]),
      '',
    ].join('\n');

    assert.deepEqual(decodePm2ProcessList(output), [
      { name: 'immersion-api', cwd: LIVE_CHECKOUT_API },
      { name: 'detached', cwd: null },
    ]);
  });

  it('refuses output with no process list or with a nameless entry instead of finding no conflict', () => {
    assert.throws(() => decodePm2ProcessList('[PM2] Spawning PM2 daemon\n'), Pm2ProcessListError);
    assert.throws(() => decodePm2ProcessList('{"name":"x"}\n'), Pm2ProcessListError);
    assert.throws(() => decodePm2ProcessList('[{"pm2_env":{}}]\n'), Pm2ProcessListError);
  });
});

describe('processes of other checkouts', () => {
  const apps = [
    { name: 'immersion-api', cwd: DEV_CHECKOUT_API },
    { name: 'immersion-web', cwd: 'D:\\Neuro\\Immersion AI\\apps\\web' },
  ];

  it('finds a process of the same name registered from another folder, even one that shares a prefix', () => {
    assert.deepEqual(processesOfOtherCheckouts(apps, [{ name: 'immersion-api', cwd: LIVE_CHECKOUT_API }], path.win32), [
      { name: 'immersion-api', cwd: LIVE_CHECKOUT_API },
    ]);
  });

  it('treats a process with no known folder as another checkout', () => {
    assert.deepEqual(processesOfOtherCheckouts(apps, [{ name: 'immersion-web', cwd: null }], path.win32), [
      { name: 'immersion-web', cwd: null },
    ]);
  });

  it('accepts this checkout in any letter case or spelling on Windows, and ignores other names', () => {
    const registered = [
      { name: 'immersion-api', cwd: 'd:\\neuro\\immersion ai\\apps\\api\\' },
      { name: 'immersion-web', cwd: 'D:/Neuro/Immersion AI/apps/web' },
      { name: 'immersion-dev-api', cwd: LIVE_CHECKOUT_API },
    ];

    assert.deepEqual(processesOfOtherCheckouts(apps, registered, path.win32), []);
  });

  it('compares case-sensitively where the file system does', () => {
    const posixApps = [{ name: 'immersion-api', cwd: '/srv/immersion/apps/api' }];

    assert.deepEqual(
      processesOfOtherCheckouts(posixApps, [{ name: 'immersion-api', cwd: '/srv/Immersion/apps/api' }], path.posix),
      [{ name: 'immersion-api', cwd: '/srv/Immersion/apps/api' }],
    );
  });
});
