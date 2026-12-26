import { WORLD_NOTES_TEXT_MAX_LENGTH } from '@immersion/contracts/chats';

export type WorldNotesSectionKey = 'characters' | 'chronicle' | 'hidden' | 'threads';

export interface WorldNotesSectionSpec {
  readonly budget: number;
  readonly key: WorldNotesSectionKey;
  readonly title: string;
}

const SECTION_SPECS: {
  readonly [Key in WorldNotesSectionKey]: WorldNotesSectionSpec & { readonly key: Key };
} = {
  characters: { budget: 2_600, key: 'characters', title: 'Персонажи' },
  hidden: { budget: 1_000, key: 'hidden', title: 'Скрытое' },
  threads: { budget: 800, key: 'threads', title: 'Нити' },
  chronicle: { budget: 1_600, key: 'chronicle', title: 'Хроника' },
};

export const WORLD_NOTES_SECTIONS: readonly WorldNotesSectionSpec[] = Object.values(SECTION_SPECS);

export const WORLD_NOTES_LOOSE_TEXT_TITLE = 'Прочее';

const SECTION_ALIASES: Readonly<Record<WorldNotesSectionKey, readonly string[]>> = {
  characters: ['персонажи', 'characters', 'character sheets', 'герои', 'действующие лица'],
  chronicle: ['хроника', 'chronicle', 'летопись'],
  hidden: ['скрытое', 'hidden', 'secrets', 'тайны', 'секреты'],
  threads: ['нити', 'threads', 'plot threads', 'open threads', 'сюжетные нити'],
};

const LOOSE_TEXT_ALIASES = ['прочее', 'other', 'без раздела'];

const DECORATION = /[*_`"'«»„“”]/gu;
const EDGE_PUNCTUATION = /^[\s:;.,!?—–-]+|[\s:;.,!?—–-]+$/gu;

export function normalizeWorldNotesKey(value: string): string {
  return value
    .normalize('NFC')
    .replace(DECORATION, '')
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/\s+/gu, ' ')
    .replace(EDGE_PUNCTUATION, '');
}

export function worldNotesSectionKeyOf(title: string): WorldNotesSectionKey | null {
  const normalized = normalizeWorldNotesKey(title);

  for (const spec of WORLD_NOTES_SECTIONS) {
    if (SECTION_ALIASES[spec.key].includes(normalized)) {
      return spec.key;
    }
  }

  return null;
}

export function isWorldNotesLooseTextTitle(title: string): boolean {
  return LOOSE_TEXT_ALIASES.includes(normalizeWorldNotesKey(title));
}

export function worldNotesSectionSpec(key: WorldNotesSectionKey): WorldNotesSectionSpec {
  return SECTION_SPECS[key];
}

export function worldNotesSectionBudgetTotal(): number {
  return WORLD_NOTES_SECTIONS.reduce((total, spec) => total + spec.budget, 0);
}

export const WORLD_NOTES_SIZE_CAP = WORLD_NOTES_TEXT_MAX_LENGTH;
