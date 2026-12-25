import { resolveProviderApiUrl } from '../../../../providers/index.js';
import type { ChatDialect } from '../chat-dialect.js';
import { readOpenAiJsonReply, readOpenAiStreamEvent } from './reply.js';
import { buildOpenAiCloudBody, buildOpenAiCompatibleBody, buildOpenAiHeaders } from './request.js';

const sharedDialect: Omit<ChatDialect, 'buildBody'> = {
  buildHeaders: buildOpenAiHeaders,
  readJson: readOpenAiJsonReply,
  readStreamEvent: readOpenAiStreamEvent,
  resolveUrl: ({ baseUrl }) => resolveProviderApiUrl(baseUrl, 'chat/completions'),
};

export const openAiCloudDialect: ChatDialect = {
  ...sharedDialect,
  buildBody: async (request) => buildOpenAiCloudBody(request),
};

export const openAiCompatibleDialect: ChatDialect = {
  ...sharedDialect,
  buildBody: async (request) => buildOpenAiCompatibleBody(request),
};
