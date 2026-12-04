import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const { InstanceSettingsError, parseInstanceSettings } = require('../../../scripts/instance/instance-settings.cjs');

const FILE = 'instance.env';
const DEV_PORTS = 'IMMERSION_API_PORT=4807\nIMMERSION_WEB_PORT=4808\n';
const utf8 = (text) => new TextEncoder().encode(text);

function issuesOf(text) {
  try {
    parseInstanceSettings(typeof text === 'string' ? utf8(text) : text, FILE);
  } catch (error) {
    if (error instanceof InstanceSettingsError) return error.issues;
    throw error;
  }
  return [];
}

describe('instance settings', () => {
  it('sets nothing for an empty or missing file, so the default instance keeps its names and ports', () => {
    assert.deepEqual(parseInstanceSettings(new Uint8Array(), FILE), {
      instance: null,
      apiPort: null,
      webPort: null,
      dataRoot: null,
    });
  });

  it('reads a named instance with its own ports and data root, trimmed', () => {
    const text = `# second instance\nIMMERSION_INSTANCE= dev \n${DEV_PORTS}IMMERSION_DATA_ROOT="D:/Test data"\n`;

    assert.deepEqual(parseInstanceSettings(utf8(text), FILE), {
      instance: 'dev',
      apiPort: '4807',
      webPort: '4808',
      dataRoot: 'D:/Test data',
    });
  });

  it('treats blank values as unset', () => {
    assert.deepEqual(parseInstanceSettings(utf8('IMMERSION_INSTANCE=\nIMMERSION_API_PORT=  \n'), FILE), {
      instance: null,
      apiPort: null,
      webPort: null,
      dataRoot: null,
    });
  });

  it('accepts lowercase names joined by single hyphens up to 32 characters', () => {
    for (const name of ['dev', 'agent-2', 'a', 'x'.repeat(32)]) {
      assert.equal(parseInstanceSettings(utf8(`IMMERSION_INSTANCE=${name}\n${DEV_PORTS}`), FILE).instance, name);
    }
  });

  it('refuses a name that would make an odd, ambiguous or unsafe PM2 process name', () => {
    for (const name of [
      'Dev',
      'dev_1',
      '-dev',
      'dev-',
      'a--b',
      'x'.repeat(33),
      '../live',
      'dev api',
      'дев',
      '/^.*$/',
    ]) {
      assert.deepEqual(issuesOf(`IMMERSION_INSTANCE="${name}"\n${DEV_PORTS}`), [
        'instance.env: IMMERSION_INSTANCE: must be lowercase latin letters and digits, in parts joined by single ' +
          'hyphens, at most 32 characters',
      ]);
    }
  });

  it('refuses a named instance that leaves either port to the defaults of the first one', () => {
    const issue =
      'instance.env: IMMERSION_INSTANCE: a named instance sets IMMERSION_API_PORT and IMMERSION_WEB_PORT, ' +
      'so that it never falls back to the ports of the default one';

    assert.deepEqual(issuesOf('IMMERSION_INSTANCE=dev\n'), [issue]);
    assert.deepEqual(issuesOf('IMMERSION_INSTANCE=dev\nIMMERSION_API_PORT=4807\n'), [issue]);
    assert.deepEqual(issuesOf('IMMERSION_INSTANCE=dev\nIMMERSION_WEB_PORT=4808\n'), [issue]);
  });

  it('refuses a misspelt or foreign key instead of ignoring the setting it was meant to be', () => {
    assert.deepEqual(issuesOf('IMMERSION_INSTANSE=dev\nNODE_ENV=production\n'), [
      'instance.env: IMMERSION_INSTANSE is not an instance setting; the settings are IMMERSION_INSTANCE, ' +
        'IMMERSION_API_PORT, IMMERSION_WEB_PORT, IMMERSION_DATA_ROOT',
      'instance.env: NODE_ENV is not an instance setting; the settings are IMMERSION_INSTANCE, ' +
        'IMMERSION_API_PORT, IMMERSION_WEB_PORT, IMMERSION_DATA_ROOT',
    ]);
  });

  it('keeps the web password and the other web client settings out of the PM2 environment', () => {
    for (const key of ['IMMERSION_WEB_PASSWORD', 'IMMERSION_WEB_LAN', 'IMMERSION_API_PROXY_TARGET']) {
      assert.deepEqual(issuesOf(`${key}=secret-value\n`), [
        `instance.env: ${key} belongs in apps/web/.env.local, which only the web client reads; ` +
          'what this file sets reaches the PM2 process list, which prints it',
      ]);
    }
  });

  it('reads a UTF-8 file with a byte order mark and refuses UTF-16 or other encodings', () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8(`IMMERSION_INSTANCE=dev\n${DEV_PORTS}`)]);

    assert.equal(parseInstanceSettings(withBom, FILE).instance, 'dev');
    assert.deepEqual(issuesOf(new Uint8Array([0xff, 0xfe, 0x49, 0x00])), ['instance.env: is UTF-16; save it as UTF-8']);
    assert.deepEqual(issuesOf(new Uint8Array([0x49, 0xc0, 0x0a])), ['instance.env: is not UTF-8; save it as UTF-8']);
  });
});
