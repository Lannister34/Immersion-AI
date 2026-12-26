import { constants } from 'node:buffer';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { isLoopbackAddress } from '../platform/net/loopback-address.js';
import { ApiConfigError, type ApiEnvironment, parseApiConfig } from './api-config.js';

const projectRoot = path.join(os.tmpdir(), 'Проекты', 'Immersion AI');

function issuesOf(env: ApiEnvironment): readonly string[] {
  try {
    parseApiConfig(env, projectRoot);
  } catch (error) {
    if (error instanceof ApiConfigError) {
      return error.issues;
    }

    throw error;
  }

  throw new Error('Expected parseApiConfig to reject the environment');
}

describe('parseApiConfig', () => {
  it('defaults to loopback, 4787, 4788 and <projectRoot>/data', () => {
    expect(parseApiConfig({}, projectRoot)).toEqual({
      host: '127.0.0.1',
      port: 4787,
      webPort: 4788,
      webOrigins: ['http://localhost:4788', 'http://127.0.0.1:4788'],
      projectRoot,
      dataRoot: path.join(projectRoot, 'data'),
      logLevel: 'info',
      openAiCompatBodyLimitMebibytes: 256,
    });
  });

  it('treats a blank IMMERSION_API_HOST as unset, so an empty value binds loopback rather than every interface', () => {
    for (const host of ['', '   ', '\t\n']) {
      expect(parseApiConfig({ IMMERSION_API_HOST: host }, projectRoot).host).toBe('127.0.0.1');
    }
  });

  it('treats a blank or whitespace value of every key as unset', () => {
    const blankEnvironment = {
      IMMERSION_API_HOST: ' ',
      IMMERSION_API_PORT: '',
      IMMERSION_WEB_PORT: '  ',
      IMMERSION_WEB_ORIGINS: '\t',
      IMMERSION_DATA_ROOT: ' ',
      IMMERSION_LOG_LEVEL: '',
      IMMERSION_OPENAI_COMPAT_BODY_LIMIT_MB: ' ',
    };

    expect(parseApiConfig(blankEnvironment, projectRoot)).toEqual(parseApiConfig({}, projectRoot));
  });

  it('trims the values it reads', () => {
    const config = parseApiConfig(
      { IMMERSION_API_HOST: ' ::1 ', IMMERSION_API_PORT: ' 4799 ', IMMERSION_LOG_LEVEL: ' warn ' },
      projectRoot,
    );

    expect(config).toMatchObject({ host: '::1', port: 4799, logLevel: 'warn' });
  });

  it('refuses a bind host outside loopback, because the API serves this computer only', () => {
    for (const host of [
      '0.0.0.0',
      '::',
      '192.168.1.5',
      '::ffff:10.0.0.1',
      'example.com',
      'localhost.example.com',
      '127.1',
      '[::1]',
      '::1%lo',
    ]) {
      expect(issuesOf({ IMMERSION_API_HOST: host })).toEqual([
        'IMMERSION_API_HOST: must be localhost or a loopback address in 127.0.0.0/8 or ::1; the API serves this computer only',
      ]);
    }
  });

  it('accepts 127.0.0.1, 127.0.0.2, ::1 and localhost as the bind host', () => {
    for (const host of ['127.0.0.1', '127.0.0.2', '::1', '::ffff:127.0.0.1', 'localhost', 'LocalHost']) {
      expect(parseApiConfig({ IMMERSION_API_HOST: host }, projectRoot).host).toBe(host);
    }
  });

  it.each([
    '127.0.0.1',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    'localhost',
  ])('lets node:net listen on the accepted bind host %s, and the bound socket is loopback', async (host) => {
    const server = createServer();

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, parseApiConfig({ IMMERSION_API_HOST: host }, projectRoot).host, resolve);
    });

    try {
      const bound = server.address();

      expect(typeof bound === 'object' && bound !== null && isLoopbackAddress(bound.address)).toBe(true);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('rejects a port with trailing characters such as 4787abc', () => {
    for (const port of ['4787abc', '47 87', '4787.0', '-1', '+4787', '0x10', '1e3', '٤٧٨٧']) {
      expect(issuesOf({ IMMERSION_API_PORT: port })).toEqual([
        'IMMERSION_API_PORT: must be a whole number from 1 to 65535',
      ]);
    }
  });

  it('rejects ports 0 and 65536 and accepts 1 and 65535', () => {
    expect(issuesOf({ IMMERSION_API_PORT: '0' })).toEqual([
      'IMMERSION_API_PORT: must be a whole number from 1 to 65535',
    ]);
    expect(issuesOf({ IMMERSION_WEB_PORT: '65536' })).toEqual([
      'IMMERSION_WEB_PORT: must be a whole number from 1 to 65535',
    ]);
    expect(parseApiConfig({ IMMERSION_API_PORT: '1', IMMERSION_WEB_PORT: '65535' }, projectRoot)).toMatchObject({
      port: 1,
      webPort: 65_535,
    });
  });

  it('rejects a web port that is the API port, set or default', () => {
    expect(issuesOf({ IMMERSION_WEB_PORT: '4787' })).toEqual([
      'IMMERSION_WEB_PORT: 4787 is the API port too; give the web client a port of its own',
    ]);
    expect(issuesOf({ IMMERSION_API_PORT: '4808', IMMERSION_WEB_PORT: '4808' })).toEqual([
      'IMMERSION_WEB_PORT: 4808 is the API port too; give the web client a port of its own',
    ]);
    expect(issuesOf({ IMMERSION_API_PORT: '4788' })).toEqual([
      'IMMERSION_WEB_PORT: 4788 is the API port too; give the web client a port of its own',
    ]);
  });

  it('serves a second instance on the port pair its environment sets', () => {
    expect(parseApiConfig({ IMMERSION_API_PORT: '4807', IMMERSION_WEB_PORT: '4808' }, projectRoot)).toMatchObject({
      port: 4807,
      webPort: 4808,
      webOrigins: ['http://localhost:4808', 'http://127.0.0.1:4808'],
    });
  });

  it('derives the default web origins from IMMERSION_WEB_PORT', () => {
    expect(parseApiConfig({ IMMERSION_WEB_PORT: '4173' }, projectRoot)).toMatchObject({
      webPort: 4173,
      webOrigins: ['http://localhost:4173', 'http://127.0.0.1:4173'],
    });
  });

  it('stores each web origin exactly as a browser sends it in the Origin header, since CORS compares strings', () => {
    expect(
      parseApiConfig(
        {
          IMMERSION_WEB_ORIGINS:
            'http://localhost:5173/,HTTP://LocalHost:5174,http://localhost:80,https://example.com:443,https://пример.example',
        },
        projectRoot,
      ).webOrigins,
    ).toEqual([
      'http://localhost:5173',
      'http://localhost:5174',
      'http://localhost',
      'https://example.com',
      'https://xn--e1afmkfd.example',
    ]);
    expect(parseApiConfig({ IMMERSION_WEB_PORT: '80' }, projectRoot).webOrigins).toEqual([
      'http://localhost',
      'http://127.0.0.1',
    ]);
  });

  it('reports each web origin once, in the form a browser sends in its Origin header', () => {
    expect(
      parseApiConfig(
        {
          IMMERSION_WEB_ORIGINS:
            ' HTTP://LocalHost:4788/ ,http://localhost:4788,http://127.0.0.1:80,http://127.0.0.1,https://ПРИМЕР.example/',
        },
        projectRoot,
      ).webOrigins,
    ).toEqual(['http://localhost:4788', 'http://127.0.0.1', 'https://xn--e1afmkfd.example']);
  });

  it('parses a comma list of web origins and rejects one with a path', () => {
    expect(
      parseApiConfig(
        { IMMERSION_WEB_ORIGINS: ' http://localhost:5173 ,, https://xn--80ak6aa92e.example ,http://[::1]:4788' },
        projectRoot,
      ).webOrigins,
    ).toEqual(['http://localhost:5173', 'https://xn--80ak6aa92e.example', 'http://[::1]:4788']);

    expect(issuesOf({ IMMERSION_WEB_ORIGINS: 'http://localhost:4788,http://localhost:4788/chat' })).toEqual([
      'IMMERSION_WEB_ORIGINS: "http://localhost:4788/chat" is not an http(s) origin without a path',
    ]);
  });

  it('rejects a web origin that is not http(s), carries credentials, a query or a hash, or is no URL at all', () => {
    for (const origin of [
      'ftp://localhost:4788',
      'localhost:4788',
      'http://user@localhost:4788',
      'http://localhost:4788?x=1',
      'http://localhost:4788#chat',
      'not a url',
    ]) {
      expect(issuesOf({ IMMERSION_WEB_ORIGINS: origin })).toEqual([
        `IMMERSION_WEB_ORIGINS: "${origin}" is not an http(s) origin without a path`,
      ]);
    }
  });

  it('rejects a web origin list with no entries', () => {
    expect(issuesOf({ IMMERSION_WEB_ORIGINS: ' , ,' })).toEqual([
      'IMMERSION_WEB_ORIGINS: must list at least one origin',
    ]);
  });

  it('resolves a relative data root against the project root, not the working directory', () => {
    expect(parseApiConfig({ IMMERSION_DATA_ROOT: 'library/Мои чаты' }, projectRoot).dataRoot).toBe(
      path.join(projectRoot, 'library', 'Мои чаты'),
    );
    expect(parseApiConfig({ IMMERSION_DATA_ROOT: '../shared data' }, projectRoot).dataRoot).toBe(
      path.join(path.dirname(projectRoot), 'shared data'),
    );
  });

  it('keeps an absolute data root as given', () => {
    const absoluteDataRoot = path.join(os.tmpdir(), 'Данные Immersion');

    expect(parseApiConfig({ IMMERSION_DATA_ROOT: absoluteDataRoot }, projectRoot).dataRoot).toBe(absoluteDataRoot);
  });

  it('accepts every pino level and rejects an unknown log level, naming the key', () => {
    for (const level of ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']) {
      expect(parseApiConfig({ IMMERSION_LOG_LEVEL: level }, projectRoot).logLevel).toBe(level);
    }

    expect(issuesOf({ IMMERSION_LOG_LEVEL: 'verbose' })).toEqual([
      'IMMERSION_LOG_LEVEL: must be one of fatal, error, warn, info, debug, trace, silent',
    ]);
  });

  it('reads the /v1 body limit in MiB, from 1 to 500', () => {
    for (const [value, mebibytes] of [
      ['1', 1],
      [' 64 ', 64],
      ['500', 500],
    ] as const) {
      expect(
        parseApiConfig({ IMMERSION_OPENAI_COMPAT_BODY_LIMIT_MB: value }, projectRoot).openAiCompatBodyLimitMebibytes,
      ).toBe(mebibytes);
    }
  });

  it('rejects a /v1 body limit outside 1-500 or with anything but digits, naming the key', () => {
    for (const value of ['0', '501', '256.5', '256MB', '-1', '1e2', '0x10', '٢٥٦']) {
      expect(issuesOf({ IMMERSION_OPENAI_COMPAT_BODY_LIMIT_MB: value })).toEqual([
        'IMMERSION_OPENAI_COMPAT_BODY_LIMIT_MB: must be a whole number of MiB from 1 to 500',
      ]);
    }
  });

  it('keeps the largest /v1 body limit under the longest string V8 holds, because Fastify collects a JSON body into one string', () => {
    const largest = parseApiConfig({ IMMERSION_OPENAI_COMPAT_BODY_LIMIT_MB: '500' }, projectRoot);

    expect(largest.openAiCompatBodyLimitMebibytes * 1024 * 1024).toBeLessThan(constants.MAX_STRING_LENGTH);
  });

  it('lists every invalid key in one error', () => {
    const environment = {
      IMMERSION_API_HOST: '0.0.0.0',
      IMMERSION_API_PORT: '4787abc',
      IMMERSION_WEB_PORT: '0',
      IMMERSION_WEB_ORIGINS: 'http://localhost:4788/chat',
      IMMERSION_LOG_LEVEL: 'verbose',
      IMMERSION_OPENAI_COMPAT_BODY_LIMIT_MB: '0',
    };

    expect(issuesOf(environment).map((issue) => issue.slice(0, issue.indexOf(':')))).toEqual([
      'IMMERSION_API_HOST',
      'IMMERSION_API_PORT',
      'IMMERSION_WEB_PORT',
      'IMMERSION_WEB_ORIGINS',
      'IMMERSION_LOG_LEVEL',
      'IMMERSION_OPENAI_COMPAT_BODY_LIMIT_MB',
    ]);
    expect(() => parseApiConfig(environment, projectRoot)).toThrow(
      /^Invalid API configuration:\n {2}IMMERSION_API_HOST: .+\n {2}IMMERSION_API_PORT: .+\n {2}IMMERSION_WEB_PORT: .+\n {2}IMMERSION_WEB_ORIGINS: .+\n {2}IMMERSION_LOG_LEVEL: .+\n {2}IMMERSION_OPENAI_COMPAT_BODY_LIMIT_MB: .+$/u,
    );
  });

  it('accepts the environment PM2 passes today and ignores the keys it does not name', () => {
    const pm2DataRoot = path.join(os.tmpdir(), 'Immersion AI', 'data');

    expect(
      parseApiConfig(
        {
          NODE_ENV: 'development',
          IMMERSION_API_PORT: '4787',
          IMMERSION_WEB_PORT: '4788',
          IMMERSION_DATA_ROOT: pm2DataRoot,
          IMMERSION_SMOKE_DATA_ROOT: 'not read by the API',
          PM2_HOME: path.join(os.tmpdir(), '.pm2'),
          pm_id: '0',
        },
        projectRoot,
      ),
    ).toEqual({
      host: '127.0.0.1',
      port: 4787,
      webPort: 4788,
      webOrigins: ['http://localhost:4788', 'http://127.0.0.1:4788'],
      projectRoot,
      dataRoot: pm2DataRoot,
      logLevel: 'info',
      openAiCompatBodyLimitMebibytes: 256,
    });
  });
});
