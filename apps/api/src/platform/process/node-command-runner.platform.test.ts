import { describe, expect, it } from 'vitest';

import { PID_NO_SYSTEM_ASSIGNS } from '../../test-support/pid-no-system-assigns.js';
import { nodeCommandRunner } from './node-command-runner.js';

const UNDECODED_BYTE = '\uFFFD';

describe.runIf(process.platform === 'win32')('nodeCommandRunner against the console tools of Windows', () => {
  it('reads what taskkill says about a refusal, which it writes in the console code page and not in UTF-8', async () => {
    const { exitCode, stderr } = await nodeCommandRunner('taskkill', ['/PID', String(PID_NO_SYSTEM_ASSIGNS), '/F'], {
      input: '',
      signal: new AbortController().signal,
      timeoutMs: 30_000,
    });

    expect(exitCode).toBe(128);
    expect(stderr).toContain(String(PID_NO_SYSTEM_ASSIGNS));
    expect(stderr).not.toContain(UNDECODED_BYTE);
  });
});
