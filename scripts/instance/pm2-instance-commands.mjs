export const ECOSYSTEM_FILE = 'ecosystem.config.cjs';

export function pm2InstanceCommands(action, apps) {
  return action === 'logs' ? apps.map(({ name }) => ['logs', name]) : [[action, ECOSYSTEM_FILE]];
}
