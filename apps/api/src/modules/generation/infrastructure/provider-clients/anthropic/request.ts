import { buildAnthropicAuthHeaders } from '../../../../providers/index.js';
import { carriesContent } from '../../../application/carries-content.js';
import type {
  ChatCompletionMessage,
  ChatCompletionMessagePart,
  ChatCompletionRequest,
} from '../../../application/chat-completion-client.js';
import { joinNeighbouringTexts } from '../join-neighbouring-texts.js';
import { joinTextParts } from '../join-text-parts.js';
import { parseAnthropicImageSource } from './parse-image-source.js';
import type { AnthropicMessage, AnthropicPayload } from './request-wire.js';
import { buildAnthropicSamplingPayload, resolveAnthropicSamplingSupport } from './sampling-policy.js';

function buildContentBlock(part: ChatCompletionMessagePart): AnthropicMessage['content'] {
  if (part.type === 'image') {
    const source = parseAnthropicImageSource(part.url);

    return source === null ? [] : [{ source, type: 'image' }];
  }

  return carriesContent(part) ? [{ text: part.text, type: 'text' }] : [];
}

function buildMessageContent({ parts }: ChatCompletionMessage): AnthropicMessage['content'] {
  return joinNeighbouringTexts(parts).flatMap(buildContentBlock);
}

export function buildAnthropicPayload(messages: ChatCompletionRequest['messages']): AnthropicPayload {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => joinTextParts(message.parts))
    .filter((content) => content.trim().length > 0)
    .join('\n\n');

  const conversation: AnthropicMessage[] = [];

  for (const message of messages) {
    if (message.role === 'system') {
      continue;
    }

    const content = buildMessageContent(message);

    if (content.length === 0) {
      continue;
    }

    const previous = conversation.at(-1);

    if (previous?.role === message.role) {
      previous.content.push(...content);
      continue;
    }

    conversation.push({ content, role: message.role });
  }

  if (conversation[0]?.role === 'assistant') {
    conversation.unshift({ content: [{ text: '(Начало сцены.)', type: 'text' }], role: 'user' });
  }

  return { conversation, system };
}

export function buildAnthropicHeaders(apiKey: string | null) {
  return {
    ...buildAnthropicAuthHeaders(apiKey),
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
}

export function buildAnthropicBody(request: ChatCompletionRequest, maxTokens: number) {
  const { conversation, system } = buildAnthropicPayload(request.messages);

  return {
    model: request.endpoint.model,
    messages: conversation,
    max_tokens: maxTokens,
    stream: Boolean(request.onDelta),
    ...(system ? { system } : {}),
    ...buildAnthropicSamplingPayload(request.sampling, resolveAnthropicSamplingSupport(request.endpoint.model)),
  };
}
