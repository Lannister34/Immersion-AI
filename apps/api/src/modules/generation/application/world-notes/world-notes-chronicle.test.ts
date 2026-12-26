import type { ChatMessageDto } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import { countTokensUntilOver, type TokenCounter } from '../../../prompting/index.js';
import {
  chronicleToRecord,
  fitWorldNotesChronicle,
  selectWorldNotesChronicle,
  type WorldNotesChronicleRange,
  type WorldNotesChronicleSelection,
} from './world-notes-chronicle.js';

const SPEAKERS = { assistant: 'Рассказчик', user: 'Вера' };

function message(index: number, overrides: Partial<ChatMessageDto> = {}): ChatMessageDto {
  return {
    attachments: [],
    content: `Сообщение ${index}`,
    createdAt: '2026-12-06T10:00:00.000Z',
    id: `chat:${index}`,
    reasoning: null,
    role: index % 2 === 0 ? 'assistant' : 'user',
    stoppedAtTokenLimit: false,
    ...overrides,
  };
}

const MESSAGES = Array.from({ length: 16 }, (_, index) => message(index));

function trimmed(...indexes: number[]): Set<string> {
  return new Set(indexes.map((index) => `chat:${index}`));
}

function between(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
}

function select(chronicle: WorldNotesChronicleRange | null, ...trimmedIndexes: number[]): WorldNotesChronicleSelection {
  return selectWorldNotesChronicle({
    chronicle,
    messages: MESSAGES,
    speakers: SPEAKERS,
    trimmedMessageIds: trimmed(...trimmedIndexes),
  });
}

function pendingIndexes(selection: WorldNotesChronicleSelection): number[] {
  return selection.pending.map((entry) => entry.index);
}

function fitAll(selection: WorldNotesChronicleSelection): WorldNotesChronicleRange | undefined {
  return fitWorldNotesChronicle(
    selection,
    selection.pending.map(() => 1),
    1_000,
  )?.range;
}

describe('world notes chronicle', () => {
  it('has nothing to chronicle while every message is in view', () => {
    expect(select({ from: 0, to: 0 })).toEqual({ pending: [], range: { from: 0, to: 0 }, side: 'above' });
  });

  it('takes the messages trimmed from the start that the chronicle has not reached yet', () => {
    const selection = select({ from: 0, to: 2 }, 0, 1, 2, 3);

    expect(selection).toEqual({
      pending: [
        { index: 2, text: 'Рассказчик: Сообщение 2' },
        { index: 3, text: 'Вера: Сообщение 3' },
      ],
      range: { from: 0, to: 2 },
      side: 'above',
    });
    expect(fitAll(selection)).toEqual({ from: 0, to: 4 });
  });

  it('starts the range at the first message it chronicles, leaving the opening a middle trim keeps to the narrator', () => {
    const selection = select({ from: 0, to: 0 }, 2, 3, 4);

    expect(pendingIndexes(selection)).toEqual([2, 3, 4]);
    expect(fitAll(selection)).toEqual({ from: 2, to: 5 });
  });

  it('chronicles the end of a kept opening that a middle trim lets go, before anything newer', () => {
    const selection = select({ from: 5, to: 11 }, ...between(4, 12));

    expect(selection.side).toBe('below');
    expect(pendingIndexes(selection)).toEqual([4]);
    expect(fitAll(selection)).toEqual({ from: 4, to: 11 });

    const next = select({ from: 4, to: 11 }, ...between(4, 12));
    expect(next.side).toBe('above');
    expect(pendingIndexes(next)).toEqual([11, 12]);
    expect(fitAll(next)).toEqual({ from: 4, to: 13 });
  });

  it('takes the messages nearest the range first when the dropped opening does not fit at once', () => {
    const selection = select({ from: 6, to: 11 }, ...between(3, 12));
    const block = fitWorldNotesChronicle(selection, [10, 10, 10], 25);

    expect(pendingIndexes(selection)).toEqual([5, 4, 3]);
    expect(block).toEqual({
      range: { from: 4, to: 11 },
      text: 'Рассказчик: Сообщение 4\n\nВера: Сообщение 5',
    });
  });

  it('takes the messages between the range and the trim when the kept opening grew past the range', () => {
    const grown = select({ from: 5, to: 10 }, ...between(12, 15));

    expect(pendingIndexes(grown)).toEqual(between(10, 15));
    expect(fitAll(grown)).toEqual({ from: 5, to: 16 });

    const shrunk = select({ from: 5, to: 16 }, ...between(8, 15));
    expect(shrunk.pending).toEqual([]);
  });

  it('waits while the trimmed messages do not reach the range from below', () => {
    const selection = select({ from: 8, to: 11 }, 3, 4, 5);

    expect(selection.pending).toEqual([]);
    expect(fitWorldNotesChronicle(selection, [], 100)).toBeNull();
  });

  it('starts notes kept before the chronicle existed at the current trim, so their past is not retold', () => {
    expect(select(null, 1, 2, 3)).toEqual({ pending: [], range: { from: 1, to: 4 }, side: 'above' });
    expect(select(null)).toEqual({ pending: [], range: { from: 0, to: 0 }, side: 'above' });
  });

  it('never reaches past the transcript and names images', () => {
    const messages = [
      message(0),
      message(1, {
        attachments: [{ id: 'img', mimeType: 'image/png', url: '/api/chats/chat/attachments/img' }],
        content: '',
      }),
    ];

    expect(
      selectWorldNotesChronicle({
        chronicle: { from: 3, to: 9 },
        messages,
        speakers: SPEAKERS,
        trimmedMessageIds: trimmed(),
      }).range,
    ).toEqual({ from: 2, to: 2 });
    expect(
      selectWorldNotesChronicle({
        chronicle: { from: 0, to: 0 },
        messages,
        speakers: SPEAKERS,
        trimmedMessageIds: trimmed(1),
      }).pending,
    ).toEqual([{ index: 1, text: 'Вера: [image]' }]);
  });

  it('fits the oldest messages above the range into its token budget', () => {
    const selection: WorldNotesChronicleSelection = {
      pending: [
        { index: 2, text: 'а'.repeat(40) },
        { index: 3, text: 'б'.repeat(40) },
        { index: 4, text: 'в'.repeat(40) },
      ],
      range: { from: 0, to: 2 },
      side: 'above',
    };

    expect(fitWorldNotesChronicle(selection, [10, 10, 10], 25)).toEqual({
      range: { from: 0, to: 4 },
      text: `${'а'.repeat(40)}\n\n${'б'.repeat(40)}`,
    });
    expect(fitWorldNotesChronicle(selection, [10, 10, 10], 30)?.range).toEqual({ from: 0, to: 5 });
  });

  it('cuts a single message longer than the whole budget instead of skipping it', () => {
    const selection: WorldNotesChronicleSelection = {
      pending: [{ index: 5, text: 'г'.repeat(100) }],
      range: { from: 0, to: 5 },
      side: 'above',
    };

    expect(fitWorldNotesChronicle(selection, [100], 25)).toEqual({
      range: { from: 0, to: 6 },
      text: `${'г'.repeat(25)}…`,
    });
  });

  it('records the range the chronicle reached only when a chronicle line was written', () => {
    const range = { from: 0, to: 2 };
    const block = { range: { from: 0, to: 4 }, text: '…' };

    expect(chronicleToRecord(range, block, true)).toEqual({ from: 0, to: 4 });
    expect(chronicleToRecord(range, block, false)).toEqual(range);
    expect(chronicleToRecord(range, null, false)).toEqual(range);
  });
});

describe('a chronicle counted only until its budget is passed', () => {
  const longHistory = Array.from({ length: 400 }, (_, index) => message(index));
  const selection = selectWorldNotesChronicle({
    chronicle: { from: 0, to: 0 },
    messages: longHistory,
    speakers: SPEAKERS,
    trimmedMessageIds: new Set(longHistory.slice(3, 390).map(({ id }) => id)),
  });
  const costs = new Map(selection.pending.map(({ text }, position) => [text, (position * 7919) % 53]));
  const fullCounts = selection.pending.map(({ text }) => costs.get(text) ?? 0);
  const exactFitOfAWindow = fullCounts.slice(0, 64).reduce((total, count) => total + Math.max(1, count), 0);

  it.each([
    1,
    256,
    exactFitOfAWindow - 1,
    exactFitOfAWindow,
    exactFitOfAWindow + 1,
    1_000_000,
  ])('covers the same range and text as a full count within %i tokens', async (tokenBudget) => {
    let countedTexts = 0;
    const counter: TokenCounter = {
      countTokens: async (texts) => {
        countedTexts += texts.length;

        return { counts: texts.map((text) => costs.get(text) ?? 0), method: 'exact' };
      },
    };

    const counts = await countTokensUntilOver(
      selection.pending.map(({ text }) => text),
      tokenBudget,
      counter,
    );

    expect(fitWorldNotesChronicle(selection, counts, tokenBudget)).toEqual(
      fitWorldNotesChronicle(selection, fullCounts, tokenBudget),
    );
    expect(countedTexts < selection.pending.length).toBe(tokenBudget < 1_000_000);
  });
});
