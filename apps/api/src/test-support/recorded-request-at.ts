import type { RecordedHttpRequest } from './recorded-http-request.js';

export function recordedRequestAt(requests: readonly RecordedHttpRequest[], position: number): RecordedHttpRequest {
  const request = requests.at(position);

  if (request === undefined) {
    throw new Error(`No request was recorded at position ${position}; there are ${requests.length}.`);
  }

  return request;
}
