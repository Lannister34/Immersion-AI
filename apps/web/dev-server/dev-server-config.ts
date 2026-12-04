import {
  DEFAULT_API_PORT,
  DEFAULT_WEB_PORT,
  DevServerEnvironmentSchema,
  LAN_ON_VALUES,
  WEB_PASSWORD_MIN_LENGTH,
} from './dev-server-environment-schema.js';
import { loopbackTargetPort } from './loopback-target-port.js';

export const LOOPBACK_HOST = '127.0.0.1';
export const ALL_IPV4_INTERFACES_HOST = '0.0.0.0';

export interface DevServerConfig {
  readonly apiProxyTarget: string;
  readonly host: typeof LOOPBACK_HOST | typeof ALL_IPV4_INTERFACES_HOST;
  readonly password: string | null;
  readonly port: number;
}

export class DevServerConfigError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid dev server configuration: ${issues.join('; ')}`);
    this.name = 'DevServerConfigError';
    this.issues = issues;
  }
}

export function parseDevServerConfig(env: Readonly<Record<string, string | undefined>>): DevServerConfig {
  const parsed = DevServerEnvironmentSchema.safeParse(env);

  if (!parsed.success) {
    throw new DevServerConfigError(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`));
  }

  const environment = parsed.data;
  const lanAccess = (LAN_ON_VALUES as readonly string[]).includes(environment.IMMERSION_WEB_LAN);
  const password = environment.IMMERSION_WEB_PASSWORD ?? null;
  const port = environment.IMMERSION_WEB_PORT ?? DEFAULT_WEB_PORT;
  const apiPort = environment.IMMERSION_API_PORT ?? DEFAULT_API_PORT;
  const apiProxyTarget = environment.IMMERSION_API_PROXY_TARGET ?? `http://${LOOPBACK_HOST}:${apiPort}`;
  const proxyPort = loopbackTargetPort(apiProxyTarget);
  const issues: string[] = [];

  if (lanAccess && password === null) {
    issues.push(
      `IMMERSION_WEB_PASSWORD: required when IMMERSION_WEB_LAN is on; set a password of at least ${WEB_PASSWORD_MIN_LENGTH} characters ` +
        `(доступ из сети включён без пароля: задайте IMMERSION_WEB_PASSWORD не короче ${WEB_PASSWORD_MIN_LENGTH} символов)`,
    );
  }

  if (
    environment.IMMERSION_API_PORT !== undefined &&
    environment.IMMERSION_API_PROXY_TARGET !== undefined &&
    proxyPort !== null &&
    proxyPort !== apiPort
  ) {
    issues.push(
      `IMMERSION_API_PROXY_TARGET: ${apiProxyTarget} is not the API on port ${apiPort} that IMMERSION_API_PORT sets; ` +
        'set only one of them',
    );
  } else if (proxyPort === port) {
    issues.push(
      environment.IMMERSION_API_PROXY_TARGET === undefined
        ? `IMMERSION_WEB_PORT: ${port} is the API port too; give the web client a port of its own`
        : `IMMERSION_API_PROXY_TARGET: ${apiProxyTarget} is this dev server itself; point it at the API`,
    );
  }

  if (issues.length > 0) {
    throw new DevServerConfigError(issues);
  }

  return {
    apiProxyTarget,
    host: lanAccess ? ALL_IPV4_INTERFACES_HOST : LOOPBACK_HOST,
    password,
    port,
  };
}
