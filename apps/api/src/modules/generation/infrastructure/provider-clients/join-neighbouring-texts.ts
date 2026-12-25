import { carriesContent } from '../../application/carries-content.js';
import type { ChatCompletionMessage, ChatCompletionMessagePart } from '../../application/chat-completion-client.js';
import { joinTextParts } from './join-text-parts.js';

export function joinNeighbouringTexts(parts: ChatCompletionMessage['parts']): ChatCompletionMessagePart[] {
  if (parts.every((part) => part.type === 'text')) {
    return [{ text: joinTextParts(parts), type: 'text' }];
  }

  const joined: ChatCompletionMessagePart[] = [];

  for (const part of parts.filter(carriesContent)) {
    const previous = joined.at(-1);

    if (part.type === 'text' && previous?.type === 'text') {
      joined[joined.length - 1] = { text: joinTextParts([previous, part]), type: 'text' };
    } else {
      joined.push(part);
    }
  }

  return joined;
}
