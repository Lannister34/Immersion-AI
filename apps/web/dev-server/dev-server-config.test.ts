import { describe, expect, it } from 'vitest';

import {
  ALL_IPV4_INTERFACES_HOST,
  DevServerConfigError,
  LOOPBACK_HOST,
  parseDevServerConfig,
} from './dev-server-config.js';

function issuesOf(env: Record<string, string>): readonly string[] {
  try {
    parseDevServerConfig(env);
  } catch (error) {
    if (error instanceof DevServerConfigError) return error.issues;
    throw error;
  }

  return [];
}

describe('parseDevServerConfig', () => {
  it('binds loopback on port 4788 and proxies to the local API on 4787 when nothing is set', () => {
    expect(parseDevServerConfig({})).toEqual({
      apiProxyTarget: 'http://127.0.0.1:4787',
      host: LOOPBACK_HOST,
      password: null,
      port: 4788,
    });
  });

  it('opens every IPv4 interface only for an explicit yes, in any case', () => {
    for (const value of ['1', 'true', 'TRUE', ' True ', 'yes', 'On']) {
      expect(parseDevServerConfig({ IMMERSION_WEB_LAN: value, IMMERSION_WEB_PASSWORD: '4821' }).host).toBe(
        ALL_IPV4_INTERFACES_HOST,
      );
    }
  });

  it('stays on loopback for an explicit no or a blank value', () => {
    for (const value of ['0', 'false', 'FALSE', 'no', 'Off', '', '   ']) {
      expect(parseDevServerConfig({ IMMERSION_WEB_LAN: value }).host).toBe(LOOPBACK_HOST);
    }
  });

  it('refuses any other value instead of guessing', () => {
    expect(issuesOf({ IMMERSION_WEB_LAN: 'enabled' })).toEqual([
      'IMMERSION_WEB_LAN: must be one of 1, true, yes, on, 0, false, no, off',
    ]);
    expect(issuesOf({ IMMERSION_WEB_LAN: '192.168.1.10' })).toHaveLength(1);
  });

  it('refuses to open the LAN without a password, in English and Russian', () => {
    expect(issuesOf({ IMMERSION_WEB_LAN: '1' })).toEqual([
      'IMMERSION_WEB_PASSWORD: required when IMMERSION_WEB_LAN is on; set a password of at least 4 characters ' +
        '(доступ из сети включён без пароля: задайте IMMERSION_WEB_PASSWORD не короче 4 символов)',
    ]);
    expect(issuesOf({ IMMERSION_WEB_LAN: '1', IMMERSION_WEB_PASSWORD: '   ' })).toHaveLength(1);
  });

  it('accepts a 4-digit PIN and refuses anything shorter', () => {
    expect(parseDevServerConfig({ IMMERSION_WEB_LAN: '1', IMMERSION_WEB_PASSWORD: '0042' }).password).toBe('0042');
    expect(issuesOf({ IMMERSION_WEB_LAN: '1', IMMERSION_WEB_PASSWORD: '123' })).toEqual([
      'IMMERSION_WEB_PASSWORD: must be at least 4 characters (пароль не короче 4 символов)',
    ]);
  });

  it('applies a set password with the LAN off too, so this computer asks for it as well', () => {
    expect(parseDevServerConfig({ IMMERSION_WEB_PASSWORD: '4821' })).toMatchObject({
      host: LOOPBACK_HOST,
      password: '4821',
    });
  });

  it('takes the API proxy target from its key and refuses one that is not an http(s) URL', () => {
    expect(parseDevServerConfig({ IMMERSION_API_PROXY_TARGET: 'http://127.0.0.1:4797' }).apiProxyTarget).toBe(
      'http://127.0.0.1:4797',
    );
    expect(issuesOf({ IMMERSION_API_PROXY_TARGET: 'ftp://127.0.0.1' })).toHaveLength(1);
  });

  it('serves on the port its key sets and proxies to the API port its key sets', () => {
    expect(parseDevServerConfig({ IMMERSION_WEB_PORT: ' 4808 ', IMMERSION_API_PORT: '4807' })).toMatchObject({
      apiProxyTarget: 'http://127.0.0.1:4807',
      port: 4808,
    });
  });

  it('treats blank ports as unset', () => {
    expect(parseDevServerConfig({ IMMERSION_WEB_PORT: '  ', IMMERSION_API_PORT: '' })).toMatchObject({
      apiProxyTarget: 'http://127.0.0.1:4787',
      port: 4788,
    });
  });

  it('refuses a port that is not a whole number from 1 to 65535', () => {
    for (const port of ['0', '65536', '-1', '4788.5', '0x12bc', '4788abc', '1e3']) {
      expect(issuesOf({ IMMERSION_WEB_PORT: port })).toEqual([
        'IMMERSION_WEB_PORT: must be a whole number from 1 to 65535',
      ]);
      expect(issuesOf({ IMMERSION_API_PORT: port })).toEqual([
        'IMMERSION_API_PORT: must be a whole number from 1 to 65535',
      ]);
    }
  });

  it('refuses a web port that is the API port, set or default', () => {
    expect(issuesOf({ IMMERSION_WEB_PORT: '4787' })).toEqual([
      'IMMERSION_WEB_PORT: 4787 is the API port too; give the web client a port of its own',
    ]);
    expect(issuesOf({ IMMERSION_WEB_PORT: '4807', IMMERSION_API_PORT: '4807' })).toEqual([
      'IMMERSION_WEB_PORT: 4807 is the API port too; give the web client a port of its own',
    ]);
  });

  it('refuses an API port and a proxy target that name different local APIs', () => {
    expect(issuesOf({ IMMERSION_API_PORT: '4807', IMMERSION_API_PROXY_TARGET: 'http://127.0.0.1:4787' })).toEqual([
      'IMMERSION_API_PROXY_TARGET: http://127.0.0.1:4787 is not the API on port 4807 that IMMERSION_API_PORT sets; ' +
        'set only one of them',
    ]);
    expect(issuesOf({ IMMERSION_API_PORT: '80', IMMERSION_API_PROXY_TARGET: 'http://localhost' })).toEqual([]);
  });

  it('accepts an API port with a proxy target on another machine, where the port cannot be compared', () => {
    expect(
      parseDevServerConfig({ IMMERSION_API_PORT: '4807', IMMERSION_API_PROXY_TARGET: 'http://192.168.1.20:9000' })
        .apiProxyTarget,
    ).toBe('http://192.168.1.20:9000');
  });

  it('refuses a proxy target that is this dev server itself', () => {
    expect(issuesOf({ IMMERSION_API_PROXY_TARGET: 'http://localhost:4788' })).toEqual([
      'IMMERSION_API_PROXY_TARGET: http://localhost:4788 is this dev server itself; point it at the API',
    ]);
  });

  it('accepts the smoke run, which sets only the proxy target and passes its port on the command line', () => {
    expect(
      parseDevServerConfig({
        IMMERSION_API_PROXY_TARGET: 'http://127.0.0.1:4797',
        IMMERSION_WEB_LAN: '0',
        IMMERSION_WEB_PASSWORD: '',
      }),
    ).toMatchObject({ apiProxyTarget: 'http://127.0.0.1:4797', port: 4788 });
  });

  it('reports every problem at once', () => {
    expect(issuesOf({ IMMERSION_WEB_LAN: '1', IMMERSION_WEB_PORT: '4787' })).toHaveLength(2);
  });
});
