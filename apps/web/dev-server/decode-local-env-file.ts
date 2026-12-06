import { parseEnv } from 'node:util';

import { DevServerConfigError } from './dev-server-config.js';
import { DevServerEnvironmentSchema } from './dev-server-environment-schema.js';

const OWNED_KEY_PREFIX = 'IMMERSION_';
const INSTANCE_PORT_KEYS: readonly string[] = ['IMMERSION_WEB_PORT', 'IMMERSION_API_PORT'];
const DEV_SERVER_KEYS: readonly string[] = DevServerEnvironmentSchema.keyof().options;

function keyIssue(fileName: string, key: string): string {
  return INSTANCE_PORT_KEYS.includes(key)
    ? `${fileName}: ${key} is set for the whole instance in instance.env at the repository root, so the API gets it too`
    : `${fileName}: ${key} is not a dev server setting`;
}

function startsWith(bytes: Uint8Array, prefix: readonly number[]): boolean {
  return prefix.every((byte, index) => bytes[index] === byte);
}

export function decodeLocalEnvFile(bytes: Uint8Array, fileName: string): Record<string, string> {
  if (startsWith(bytes, [0xff, 0xfe]) || startsWith(bytes, [0xfe, 0xff])) {
    throw new DevServerConfigError([`${fileName}: is UTF-16; save it as UTF-8`]);
  }

  let text: string;

  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new DevServerConfigError([`${fileName}: is not UTF-8; save it as UTF-8`]);
  }

  const env = parseEnv(text);
  const refusedKeys = Object.keys(env).filter(
    (key) => key.startsWith(OWNED_KEY_PREFIX) && (!DEV_SERVER_KEYS.includes(key) || INSTANCE_PORT_KEYS.includes(key)),
  );

  if (refusedKeys.length > 0) {
    throw new DevServerConfigError(refusedKeys.map((key) => keyIssue(fileName, key)));
  }

  return Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}
