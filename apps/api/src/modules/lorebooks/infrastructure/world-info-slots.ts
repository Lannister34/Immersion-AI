import { LorebookEntryIdSchema } from '@immersion/contracts/lorebooks';

import { isStoredObject } from '../../../platform/storage/stored-object.js';
import type { StoredEntry } from './world-info-entry-codec.js';

export interface ReadableEntrySlot {
  readonly kind: 'entry';
  readonly place: string;
  readonly id: string;
  readonly entry: StoredEntry;
}

export interface UnreadableEntrySlot {
  readonly kind: 'unreadable';
  readonly place: string;
  readonly stored: unknown;
}

export type WorldInfoSlot = ReadableEntrySlot | UnreadableEntrySlot;

const WHOLE_NUMBER = /^(?:0|[1-9]\d*)$/;

function placedValues(entries: unknown): [string, unknown][] {
  if (entries === undefined || entries === null) return [];
  return Object.entries(isStoredObject(entries) || Array.isArray(entries) ? entries : [entries]);
}

function idFromUid(uid: unknown): string | null {
  if (typeof uid !== 'number' && typeof uid !== 'string') return null;
  const parsed = LorebookEntryIdSchema.safeParse(String(uid));
  return parsed.success ? parsed.data : null;
}

function isEntryNumber(text: string): boolean {
  return WHOLE_NUMBER.test(text) && Number.isSafeInteger(Number(text));
}

function numberAfter(number: number): number {
  return Number.isSafeInteger(number + 1) ? number + 1 : 0;
}

export function createEntryNumbers(taken: Iterable<string>): () => number {
  const used = new Set(taken);
  let next = 0;
  for (const text of used) {
    if (isEntryNumber(text)) next = Math.max(next, Number(text));
  }

  return () => {
    while (used.has(String(next))) next = numberAfter(next);
    used.add(String(next));
    return next;
  };
}

export function readWorldInfoSlots(entries: unknown): WorldInfoSlot[] {
  const placed = placedValues(entries);
  const ownIds = new Map<string, string>();
  const numbers = new Map<string, number>();
  const taken = new Set<string>();

  for (const [place, stored] of placed) {
    const id = isStoredObject(stored) ? idFromUid(stored.uid) : null;
    if (id === null || taken.has(id)) continue;
    ownIds.set(place, id);
    taken.add(id);
  }

  for (const [place, stored] of placed) {
    if (!isStoredObject(stored) || ownIds.has(place) || !isEntryNumber(place) || taken.has(place)) continue;
    numbers.set(place, Number(place));
    taken.add(place);
  }

  const nextNumber = createEntryNumbers(taken);
  return placed.map(([place, stored]) => {
    if (!isStoredObject(stored)) return { kind: 'unreadable', place, stored };

    const ownId = ownIds.get(place);
    if (ownId !== undefined) return { entry: stored, id: ownId, kind: 'entry', place };

    const uid = numbers.get(place) ?? nextNumber();
    return { entry: { ...stored, uid }, id: String(uid), kind: 'entry', place };
  });
}
