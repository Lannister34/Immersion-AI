import { ProviderGenerationError } from '../../application/generation-errors.js';

export type ExpectedReply = 'stream' | 'whole';

export interface ReplyTimeLimits {
  readonly signal: AbortSignal;
  chunkArrived(): void;
  expectWholeReply(): void;
  stop(): void;
}

const MINUTE_MS = 60_000;
const REPLY_START_LIMIT_MS = 10 * MINUTE_MS;
const STREAM_SILENCE_LIMIT_MS = 5 * MINUTE_MS;

const START_EXPIRY_MESSAGES: Readonly<Record<ExpectedReply, string>> = {
  stream:
    `Модель не начала отвечать за ${REPLY_START_LIMIT_MS / MINUTE_MS} минут, запрос прерван. ` +
    'Уменьшите контекст или выберите модель полегче.',
  whole:
    `Модель не прислала весь ответ за ${REPLY_START_LIMIT_MS / MINUTE_MS} минут, запрос прерван. ` +
    'Уменьшите лимит ответа или контекст.',
};
const SILENCE_EXPIRY_MESSAGE =
  `Модель замолчала на ${STREAM_SILENCE_LIMIT_MS / MINUTE_MS} минут посреди ответа, запрос прерван. ` +
  'Проверьте сервер модели и повторите.';

export function startReplyTimeLimits(expected: ExpectedReply, callerSignal: AbortSignal | undefined): ReplyTimeLimits {
  const controller = new AbortController();
  let expiryMessage = START_EXPIRY_MESSAGES[expected];
  const expire = () => controller.abort(new ProviderGenerationError(expiryMessage));
  let timer = setTimeout(expire, REPLY_START_LIMIT_MS);

  return {
    signal: callerSignal ? AbortSignal.any([callerSignal, controller.signal]) : controller.signal,
    chunkArrived() {
      clearTimeout(timer);
      expiryMessage = SILENCE_EXPIRY_MESSAGE;
      timer = setTimeout(expire, STREAM_SILENCE_LIMIT_MS);
    },
    expectWholeReply() {
      expiryMessage = START_EXPIRY_MESSAGES.whole;
    },
    stop() {
      clearTimeout(timer);
    },
  };
}
