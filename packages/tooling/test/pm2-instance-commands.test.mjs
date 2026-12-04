import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { otherCheckoutRefusal } from '../../../scripts/instance/other-checkout-refusal.mjs';
import {
  PM2_INSTANCE_ACTIONS,
  Pm2InstanceUsageError,
  parsePm2InstanceAction,
} from '../../../scripts/instance/pm2-instance-arguments.mjs';
import { pm2InstanceCommands } from '../../../scripts/instance/pm2-instance-commands.mjs';

const APPS = [
  { name: 'immersion-dev-api', cwd: '/srv/dev/apps/api' },
  { name: 'immersion-dev-web', cwd: '/srv/dev/apps/web' },
];

describe('pm2-instance arguments', () => {
  it('takes exactly one known action', () => {
    for (const action of PM2_INSTANCE_ACTIONS) assert.equal(parsePm2InstanceAction([action]), action);
  });

  it('refuses no action, an unknown one or extra arguments instead of guessing', () => {
    for (const args of [[], ['kill'], ['START'], ['logs', '--lines'], ['start', 'ecosystem.config.cjs']]) {
      assert.throws(() => parsePm2InstanceAction(args), Pm2InstanceUsageError);
    }
  });
});

describe('pm2-instance commands', () => {
  it('acts on the ecosystem file of this checkout', () => {
    for (const action of ['start', 'stop', 'restart', 'delete']) {
      assert.deepEqual(pm2InstanceCommands(action, APPS), [[action, 'ecosystem.config.cjs']]);
    }
  });

  it('streams the logs of each process of this instance by its name', () => {
    assert.deepEqual(pm2InstanceCommands('logs', APPS), [
      ['logs', 'immersion-dev-api'],
      ['logs', 'immersion-dev-web'],
    ]);
  });
});

describe('other checkout refusal', () => {
  it('names each process, the folder it runs from, and the file that gives this checkout its own names', () => {
    assert.deepEqual(
      otherCheckoutRefusal(
        [
          { name: 'immersion-api', cwd: 'D:/Live/apps/api' },
          { name: 'immersion-web', cwd: null },
        ],
        'D:/Dev/instance.env',
      ),
      [
        'immersion-api is already registered in PM2 from D:/Live/apps/api, not from this checkout.',
        'immersion-web is already registered in PM2 from an unknown folder, not from this checkout.',
        'Nothing was changed. To run this checkout beside it, set IMMERSION_INSTANCE and both ports in D:/Dev/instance.env.',
      ],
    );
  });
});
