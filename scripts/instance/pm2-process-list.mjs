export class Pm2ProcessListError extends Error {
  constructor(detail) {
    super(`Cannot read the PM2 process list: ${detail}`);
    this.name = 'Pm2ProcessListError';
  }
}

function parsedList(output) {
  for (const line of output.split(/\r?\n/).reverse()) {
    if (!line.startsWith('[')) continue;
    try {
      const value = JSON.parse(line);
      if (Array.isArray(value)) return value;
    } catch {}
  }
  throw new Pm2ProcessListError('pm2 jlist printed no JSON array');
}

export function decodePm2ProcessList(output) {
  return parsedList(output).map((entry) => {
    if (typeof entry?.name !== 'string') throw new Pm2ProcessListError('an entry has no name');
    const cwd = entry.pm2_env?.pm_cwd;
    return { name: entry.name, cwd: typeof cwd === 'string' ? cwd : null };
  });
}
