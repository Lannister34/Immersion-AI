const LOOPBACK_HOSTNAMES = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/u;
const DEFAULT_PORTS: Readonly<Record<string, number>> = { 'http:': 80, 'https:': 443 };

export function loopbackTargetPort(target: string): number | null {
  const url = new URL(target);

  if (!LOOPBACK_HOSTNAMES.test(url.hostname)) {
    return null;
  }

  return url.port === '' ? (DEFAULT_PORTS[url.protocol] ?? null) : Number(url.port);
}
