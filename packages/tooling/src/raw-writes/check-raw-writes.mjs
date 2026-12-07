import { fileURLToPath } from 'node:url';
import { runRawWriteGate } from './raw-write-gate.mjs';
import { RawWriteGateError } from './raw-write-gate-error.mjs';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const allowListPath = fileURLToPath(new URL('../../raw-write-allow-list.json', import.meta.url));

try {
  const { exitCode, lines } = runRawWriteGate({ root, allowListPath });
  for (const line of lines) process.stderr.write(`${line}\n`);
  process.exitCode = exitCode;
} catch (error) {
  process.stderr.write(`${error instanceof RawWriteGateError ? error.message : String(error?.stack ?? error)}\n`);
  process.exitCode = 2;
}
