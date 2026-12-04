import { ProviderStreamMalformedError } from '../../application/generation-errors.js';

export function parseStreamFrame(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch {
    throw new ProviderStreamMalformedError();
  }
}
