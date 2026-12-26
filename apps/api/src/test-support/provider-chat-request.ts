import type { HttpStub } from './http-stub.js';
import {
  type ProviderChatRequestFixture,
  ProviderChatRequestFixtureSchema,
} from './provider-chat-request-fixture-schema.js';
import { recordedRequestAt } from './recorded-request-at.js';

export function readProviderChatRequest(http: Pick<HttpStub, 'requests'>, index = 0): ProviderChatRequestFixture {
  return recordedRequestAt(http.requests, index).json(ProviderChatRequestFixtureSchema);
}
