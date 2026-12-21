import { describe, expect, it } from 'vitest';

import type { ChatMessageRecord } from '../domain/chat-records.js';
import { transcriptPreconditionOf } from './transcript-precondition-of.js';

function message(role: ChatMessageRecord['role'], content: string, position: number): ChatMessageRecord {
  return {
    attachments: [{ id: 'снимок.png', mimeType: 'image/png' }],
    content,
    createdAt: `2026-03-01T10:00:0${position}.000Z`,
    id: `маяк:${position}`,
    reasoning: 'размышление',
    role,
    stoppedAtTokenLimit: true,
  };
}

describe('transcriptPreconditionOf', () => {
  it('describes an empty transcript by a count of zero and no last message', () => {
    expect(transcriptPreconditionOf([])).toEqual({ lastMessage: null, messageCount: 0 });
  });

  it('keeps only the count and the role and content of the last message', () => {
    expect(
      transcriptPreconditionOf([
        message('user', 'Где маяк?', 1),
        message('assistant', 'За дюнами, у старой пристани.', 2),
      ]),
    ).toEqual({
      lastMessage: { content: 'За дюнами, у старой пристани.', role: 'assistant' },
      messageCount: 2,
    });
  });
});
