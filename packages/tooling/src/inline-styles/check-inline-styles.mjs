import { fileURLToPath } from 'node:url';
import { runInlineStyleGate } from './inline-style-gate.mjs';
import { InlineStyleGateError } from './inline-style-gate-error.mjs';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

try {
  const { exitCode, lines } = runInlineStyleGate({ root });
  for (const line of lines) process.stderr.write(`${line}\n`);
  process.exitCode = exitCode;
} catch (error) {
  process.stderr.write(`${error instanceof InlineStyleGateError ? error.message : String(error?.stack ?? error)}\n`);
  process.exitCode = 2;
}
