import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createHttpStub, type HttpStub } from '../../../../test-support/http-stub.js';
import { createManualClock, type ManualClock } from '../../../../test-support/manual-clock.js';
import { ProviderTokenCounter } from './token-counter.js';

const BASE_URL = 'http://127.0.0.1:6021';
const TARGET = { baseUrl: BASE_URL, model: 'Квен-7B.gguf' };
const TOKENIZE_URL = `${BASE_URL}/tokenize`;
const TOKEN_COUNT_URL = `${BASE_URL}/api/extra/tokencount`;

const LlamaTokenizeRequestSchema = z.object({ content: z.string() });
const KoboldTokenCountRequestSchema = z.object({ prompt: z.string() });

function serveLlamaTokenize(http: HttpStub): void {
  http.on('POST', TOKENIZE_URL, (request) => {
    const { content } = request.json(LlamaTokenizeRequestSchema);

    return Response.json({ tokens: Array.from({ length: content.length }, (_, index) => index) });
  });
}

function serveKoboldTokenCount(http: HttpStub, llamaProbe: 'missing' | 'refused'): void {
  if (llamaProbe === 'missing') {
    http.on('POST', TOKENIZE_URL, () => new Response('not found', { status: 404 }));
  }

  http.on('POST', TOKEN_COUNT_URL, (request) =>
    Response.json({ value: request.json(KoboldTokenCountRequestSchema).prompt.length }),
  );
}

function tokenizedTexts(http: HttpStub): string[] {
  return http.requests.map((request) => request.json(LlamaTokenizeRequestSchema).content);
}

function buildCounter(http: HttpStub, clock: ManualClock = createManualClock()): ProviderTokenCounter {
  return new ProviderTokenCounter({ clock, httpFetch: http.fetch });
}

describe('ProviderTokenCounter', () => {
  it('counts exactly via the llama-server dialect after a single probe and serves repeats from the cache', async () => {
    const http = createHttpStub();
    serveLlamaTokenize(http);
    const counter = buildCounter(http);

    const first = await counter.countTokens(['abcd', 'ef'], TARGET);

    expect(first).toEqual({ counts: [4, 2], method: 'exact' });
    expect(tokenizedTexts(http)).toEqual(['', 'abcd', 'ef']);

    const second = await counter.countTokens(['abcd', 'ghi'], TARGET);

    expect(second).toEqual({ counts: [4, 3], method: 'exact' });
    expect(tokenizedTexts(http)).toEqual(['', 'abcd', 'ef', 'ghi']);
  });

  it('counts exactly via the KoboldCpp dialect when /tokenize is absent', async () => {
    const http = createHttpStub();
    serveKoboldTokenCount(http, 'missing');
    const counter = buildCounter(http);

    const result = await counter.countTokens(['abcde'], TARGET);

    expect(result).toEqual({ counts: [5], method: 'exact' });
    expect(http.requestLines()).toEqual([`POST ${TOKENIZE_URL}`, `POST ${TOKEN_COUNT_URL}`, `POST ${TOKEN_COUNT_URL}`]);
  });

  it('falls through to the KoboldCpp dialect when the llama-server probe is refused', async () => {
    const http = createHttpStub();
    serveKoboldTokenCount(http, 'refused');
    const counter = buildCounter(http);

    const result = await counter.countTokens(['abcde'], TARGET);

    expect(result).toEqual({ counts: [5], method: 'exact' });
    expect(http.requestLines()).toEqual([`POST ${TOKENIZE_URL}`, `POST ${TOKEN_COUNT_URL}`, `POST ${TOKEN_COUNT_URL}`]);
  });

  it('sends the built-in server nothing that could carry a provider key', async () => {
    const http = createHttpStub();
    serveLlamaTokenize(http);

    await buildCounter(http).countTokens(['abcd'], TARGET);

    expect(http.requests.map(({ headers }) => Object.fromEntries(headers))).toEqual([
      { 'content-type': 'application/json' },
      { 'content-type': 'application/json' },
    ]);
  });

  it.each([
    { tokens: 'много' },
    { value: -1 },
    { value: '5' },
    [],
    null,
  ])('estimates instead of trusting an answer of the wrong shape: %j', async (payload) => {
    const http = createHttpStub();
    http.on('POST', TOKENIZE_URL, () => Response.json(payload));
    http.on('POST', TOKEN_COUNT_URL, () => Response.json(payload));

    await expect(buildCounter(http).countTokens(['abcdefgh'], TARGET)).resolves.toEqual({
      counts: [2],
      method: 'approximate',
    });
  });

  it('counts a text again once a different model serves the same base URL', async () => {
    const http = createHttpStub();
    serveLlamaTokenize(http);
    const counter = buildCounter(http);

    await counter.countTokens(['abcd'], { ...TARGET, model: 'first.gguf' });
    await counter.countTokens(['abcd'], { ...TARGET, model: 'second.gguf' });

    expect(tokenizedTexts(http)).toEqual(['', 'abcd', 'abcd']);
  });

  it('a second count of 5000 messages makes no tokenize requests', async () => {
    const http = createHttpStub();
    serveLlamaTokenize(http);
    const counter = buildCounter(http);
    const texts = Array.from({ length: 5000 }, (_, index) => `текст ${index}`);

    const first = await counter.countTokens(texts, TARGET);
    const requestsOfTheFirst = http.requests.length;
    const second = await counter.countTokens(texts, TARGET);

    expect(second).toEqual(first);
    expect(first.method).toBe('exact');
    expect(http.requests).toHaveLength(requestsOfTheFirst);
  });

  it('concurrent counts of the same text share one request', async () => {
    const http = createHttpStub();
    serveLlamaTokenize(http);
    const counter = buildCounter(http);

    const counts = await Promise.all([
      counter.countTokens(['abcd', 'abcd'], TARGET),
      counter.countTokens(['abcd'], TARGET),
    ]);

    expect(counts).toEqual([
      { counts: [4, 4], method: 'exact' },
      { counts: [4], method: 'exact' },
    ]);
    expect(tokenizedTexts(http)).toEqual(['', 'abcd']);
  });

  it('never has more than four tokenize requests in flight', async () => {
    const http = createHttpStub();
    let inFlight = 0;
    let mostInFlight = 0;
    http.on('POST', TOKENIZE_URL, async () => {
      inFlight += 1;
      mostInFlight = Math.max(mostInFlight, inFlight);
      await new Promise((resolve) => setImmediate(resolve));
      inFlight -= 1;

      return Response.json({ tokens: [1] });
    });

    await buildCounter(http).countTokens(
      Array.from({ length: 40 }, (_, index) => `${index}`),
      TARGET,
    );

    expect(mostInFlight).toBe(4);
  });

  it('a wrong-shaped response falls back to the heuristic', async () => {
    const http = createHttpStub();
    http.once('POST', TOKENIZE_URL, () => Response.json({ tokens: [] }));
    http.on('POST', TOKENIZE_URL, () => Response.json({ tokens: 'много' }));

    await expect(buildCounter(http).countTokens(['abcdefgh'], TARGET)).resolves.toEqual({
      counts: [2],
      method: 'approximate',
    });
  });

  it('cancelling the job aborts in-flight tokenize requests', async () => {
    const http = createHttpStub();
    http.once('POST', TOKENIZE_URL, () => Response.json({ tokens: [] }));
    const request = http.hold('POST', TOKENIZE_URL);
    const job = new AbortController();
    const reason = new DOMException('Генерация отменена.', 'AbortError');

    const count = buildCounter(http).countTokens(['abcd'], TARGET, { signal: job.signal });
    await request.started;
    job.abort(reason);

    await expect(count).rejects.toBe(reason);
    await request.aborted;
  });

  it('a cancelled caller does not fail another one that waits for the same text', async () => {
    const http = createHttpStub();
    http.once('POST', TOKENIZE_URL, () => Response.json({ tokens: [] }));
    const request = http.hold('POST', TOKENIZE_URL);
    const counter = buildCounter(http);
    const leaver = new AbortController();
    const stayer = new AbortController();

    const left = counter.countTokens(['abcd'], TARGET, { signal: leaver.signal });
    const { signal: requestSignal } = await request.started;
    const stayed = counter.countTokens(['abcd'], TARGET, { signal: stayer.signal });
    await new Promise((resolve) => setImmediate(resolve));
    leaver.abort();
    await expect(left).rejects.toBe(leaver.signal.reason);

    expect(requestSignal?.aborted).toBe(false);
    request.release(Response.json({ tokens: [1, 2, 3] }));
    await expect(stayed).resolves.toEqual({ counts: [3], method: 'exact' });
    expect(tokenizedTexts(http)).toEqual(['', 'abcd']);
  });

  it.each([
    { cancelledDuring: 'the probe', answeredBefore: 0 },
    { cancelledDuring: 'a count', answeredBefore: 1 },
  ])('a caller abort during $cancelledDuring does not disable exact counting', async ({ answeredBefore }) => {
    const http = createHttpStub();
    for (let answered = 0; answered < answeredBefore; answered += 1) {
      http.once('POST', TOKENIZE_URL, () => Response.json({ tokens: [] }));
    }
    const request = http.hold('POST', TOKENIZE_URL);
    serveLlamaTokenize(http);
    const counter = buildCounter(http);
    const caller = new AbortController();

    const cancelled = counter.countTokens(['abcd'], TARGET, { signal: caller.signal });
    await request.started;
    caller.abort();

    await expect(cancelled).rejects.toBe(caller.signal.reason);
    await expect(counter.countTokens(['abcd'], TARGET)).resolves.toEqual({ counts: [4], method: 'exact' });
  });

  it('falls back to the chars/4 heuristic and skips tokenize calls until the retry window passes', async () => {
    const http = createHttpStub();
    const clock = createManualClock({ stepMs: 0 });
    const counter = buildCounter(http, clock);
    const detectionRound = [`POST ${TOKENIZE_URL}`, `POST ${TOKEN_COUNT_URL}`];

    const first = await counter.countTokens(['abcdefgh'], TARGET);

    expect(first).toEqual({ counts: [2], method: 'approximate' });
    expect(http.requestLines()).toEqual(detectionRound);

    const second = await counter.countTokens(['abcdefgh'], TARGET);

    expect(second.method).toBe('approximate');
    expect(http.requestLines()).toEqual(detectionRound);

    clock.advance(61_000);

    const third = await counter.countTokens(['abcdefgh'], TARGET);

    expect(third.method).toBe('approximate');
    expect(http.requestLines()).toEqual([...detectionRound, ...detectionRound]);
  });

  it('uses the heuristic without any provider traffic when there is no tokenize target', async () => {
    const http = createHttpStub();

    const result = await buildCounter(http).countTokens(['abcd', ''], null);

    expect(result).toEqual({ counts: [1, 1], method: 'approximate' });
    expect(http.requests).toEqual([]);
  });
});
