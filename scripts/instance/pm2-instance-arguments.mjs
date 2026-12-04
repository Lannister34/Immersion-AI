export const PM2_INSTANCE_ACTIONS = ['start', 'stop', 'restart', 'delete', 'logs'];

export class Pm2InstanceUsageError extends Error {
  constructor() {
    super(`Usage: node scripts/instance/pm2-instance.mjs <${PM2_INSTANCE_ACTIONS.join('|')}>`);
    this.name = 'Pm2InstanceUsageError';
  }
}

export function parsePm2InstanceAction(args) {
  if (args.length !== 1 || !PM2_INSTANCE_ACTIONS.includes(args[0])) {
    throw new Pm2InstanceUsageError();
  }
  return args[0];
}
