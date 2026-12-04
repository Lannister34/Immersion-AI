import { describe, expect, it } from 'vitest';

import { loopbackTargetPort } from './loopback-target-port.js';

describe('loopbackTargetPort', () => {
  it('reads the port of a target on this computer', () => {
    expect(loopbackTargetPort('http://127.0.0.1:4787')).toBe(4787);
    expect(loopbackTargetPort('http://LOCALHOST:4807/')).toBe(4807);
    expect(loopbackTargetPort('http://127.1.2.3:5000')).toBe(5000);
    expect(loopbackTargetPort('http://[::1]:4787')).toBe(4787);
  });

  it('takes the scheme default when the target names no port', () => {
    expect(loopbackTargetPort('http://localhost')).toBe(80);
    expect(loopbackTargetPort('https://127.0.0.1')).toBe(443);
  });

  it('has no port to compare for a target on another machine', () => {
    expect(loopbackTargetPort('http://192.168.1.20:4787')).toBeNull();
    expect(loopbackTargetPort('http://localhost.example:4787')).toBeNull();
    expect(loopbackTargetPort('http://[::2]:4787')).toBeNull();
  });
});
