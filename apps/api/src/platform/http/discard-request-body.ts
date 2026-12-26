import type { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';

import { type SettlesWithinOptions, settlesWithin } from '../concurrency/settles-within.js';

export async function discardRequestBody(body: Readable, limits: SettlesWithinOptions): Promise<void> {
  body.resume();
  await settlesWithin(finished(body, { writable: false }), limits);
}
