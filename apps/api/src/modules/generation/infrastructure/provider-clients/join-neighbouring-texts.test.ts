import { describe, expect, it } from 'vitest';

import type { ChatCompletionMessagePart } from '../../application/chat-completion-client.js';
import { joinNeighbouringTexts } from './join-neighbouring-texts.js';

const IMAGE: ChatCompletionMessagePart = { type: 'image', url: 'data:image/png;base64,AAAA' };

function text(value: string): ChatCompletionMessagePart {
  return { text: value, type: 'text' };
}

describe('joinNeighbouringTexts', () => {
  it('counts texts on both sides of a dropped blank part as neighbours', () => {
    expect(joinNeighbouringTexts([IMAGE, text('Раз.'), text(' \n '), text('Два.')])).toEqual([
      IMAGE,
      text('Раз.\nДва.'),
    ]);
  });

  it('never joins texts across an image, even with blank parts around it', () => {
    const parts = [text('Раз.'), text(' '), IMAGE, text(''), text('Два.')];

    expect(joinNeighbouringTexts(parts)).toEqual([text('Раз.'), IMAGE, text('Два.')]);
  });

  it('joins a run of more than two texts in order', () => {
    expect(joinNeighbouringTexts([text('Раз.'), text('Два.'), text('Три.'), IMAGE])).toEqual([
      text('Раз.\nДва.\nТри.'),
      IMAGE,
    ]);
  });

  it('keeps the blank parts of a message without images, whose text goes out as it always did', () => {
    expect(joinNeighbouringTexts([text('Раз.'), text(' '), text('Два.')])).toEqual([text('Раз.\n \nДва.')]);
  });
});
