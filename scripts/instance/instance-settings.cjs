const { parseEnv } = require('node:util');

const INSTANCE_FILE_NAME = 'instance.env';
const INSTANCE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const INSTANCE_NAME_MAX_LENGTH = 32;
const INSTANCE_KEYS = ['IMMERSION_INSTANCE', 'IMMERSION_API_PORT', 'IMMERSION_WEB_PORT', 'IMMERSION_DATA_ROOT'];
const WEB_CLIENT_KEYS = ['IMMERSION_WEB_PASSWORD', 'IMMERSION_WEB_LAN', 'IMMERSION_API_PROXY_TARGET'];

class InstanceSettingsError extends Error {
  constructor(issues) {
    super(`Invalid instance settings:\n${issues.map((issue) => `  ${issue}`).join('\n')}`);
    this.name = 'InstanceSettingsError';
    this.issues = issues;
  }
}

function startsWith(bytes, prefix) {
  return prefix.every((byte, index) => bytes[index] === byte);
}

function decodeText(bytes, fileName) {
  if (startsWith(bytes, [0xff, 0xfe]) || startsWith(bytes, [0xfe, 0xff])) {
    throw new InstanceSettingsError([`${fileName}: is UTF-16; save it as UTF-8`]);
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new InstanceSettingsError([`${fileName}: is not UTF-8; save it as UTF-8`]);
  }
}

function keyIssue(fileName, key) {
  if (WEB_CLIENT_KEYS.includes(key)) {
    return (
      `${fileName}: ${key} belongs in apps/web/.env.local, which only the web client reads; ` +
      'what this file sets reaches the PM2 process list, which prints it'
    );
  }

  return `${fileName}: ${key} is not an instance setting; the settings are ${INSTANCE_KEYS.join(', ')}`;
}

function parseInstanceSettings(bytes, fileName) {
  const env = parseEnv(decodeText(bytes, fileName));
  const issues = Object.keys(env)
    .filter((key) => !INSTANCE_KEYS.includes(key))
    .map((key) => keyIssue(fileName, key));
  const settingOf = (key) => env[key]?.trim() || null;
  const settings = {
    instance: settingOf('IMMERSION_INSTANCE'),
    apiPort: settingOf('IMMERSION_API_PORT'),
    webPort: settingOf('IMMERSION_WEB_PORT'),
    dataRoot: settingOf('IMMERSION_DATA_ROOT'),
  };

  if (
    settings.instance !== null &&
    (!INSTANCE_NAME.test(settings.instance) || settings.instance.length > INSTANCE_NAME_MAX_LENGTH)
  ) {
    issues.push(
      `${fileName}: IMMERSION_INSTANCE: must be lowercase latin letters and digits, in parts joined by single ` +
        `hyphens, at most ${INSTANCE_NAME_MAX_LENGTH} characters`,
    );
  }

  if (settings.instance !== null && (settings.apiPort === null || settings.webPort === null)) {
    issues.push(
      `${fileName}: IMMERSION_INSTANCE: a named instance sets IMMERSION_API_PORT and IMMERSION_WEB_PORT, ` +
        'so that it never falls back to the ports of the default one',
    );
  }

  if (issues.length > 0) {
    throw new InstanceSettingsError(issues);
  }

  return settings;
}

module.exports = { INSTANCE_FILE_NAME, InstanceSettingsError, parseInstanceSettings };
