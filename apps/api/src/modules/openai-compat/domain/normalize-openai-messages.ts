import { carriesContent } from '../../generation/index.js';
import type { OpenAiRequestMessage } from './openai-chat-completion-request-schema.js';
import { UnsupportedOpenAiFeatureError } from './unsupported-openai-feature-error.js';

function toPromptRole(role: string): 'assistant' | 'system' | 'user' {
  if (role === 'assistant') {
    return 'assistant';
  }

  if (role === 'system' || role === 'developer') {
    return 'system';
  }

  if (role === 'user') {
    return 'user';
  }

  throw new UnsupportedOpenAiFeatureError(`Role "${role}" is not supported; use system, user or assistant.`);
}

type NormalizedOpenAiMessagePart =
  | { readonly text: string; readonly type: 'text' }
  | { readonly type: 'image'; readonly url: string };

export interface NormalizedOpenAiMessage {
  readonly parts: readonly NormalizedOpenAiMessagePart[];
  readonly role: 'assistant' | 'system' | 'user';
}

function readContentParts(content: OpenAiRequestMessage['content']): NormalizedOpenAiMessagePart[] {
  if (typeof content === 'string') {
    return [{ text: content, type: 'text' }];
  }

  const parts: NormalizedOpenAiMessagePart[] = [];

  for (const part of content ?? []) {
    if (part.type === 'text' && part.text) {
      parts.push({ text: part.text, type: 'text' });
    }

    if (part.type === 'image_url' && part.image_url) {
      parts.push({ type: 'image', url: part.image_url.url });
    }
  }

  return parts;
}

export function normalizeOpenAiMessages(messages: OpenAiRequestMessage[]): NormalizedOpenAiMessage[] {
  const normalized: NormalizedOpenAiMessage[] = [];

  for (const message of messages) {
    const role = toPromptRole(message.role);
    const parts = readContentParts(message.content);

    if (parts.some(carriesContent)) {
      normalized.push({ parts, role });
    }
  }

  if (normalized.length === 0) {
    throw new UnsupportedOpenAiFeatureError('Request contains no message content.');
  }

  return normalized;
}
