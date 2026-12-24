import { DRAFT_PLACEHOLDER_PATTERN } from './draft-placeholder-pattern.js';

const RUSSIAN_DECLENSION_ENDINGS = 'ами|ями|ах|ях|ой|ей|ёй|ою|ею|ом|ем|ём|ью|ам|ям|[аяоеёиыуюй]';
const DECLINED_WORD_MIN_LENGTH = 3;

function isReplaceableName(name: string): boolean {
  const isOneCyrillicLetter = /^\p{Script=Cyrillic}$/u.test(name);

  return /[\p{L}\p{N}]/u.test(name) && !isOneCyrillicLetter;
}

function nameWordPattern(word: string, isWholeName: boolean): string {
  if (!/^\p{Script=Cyrillic}+$/u.test(word)) {
    return word.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  }

  if (word.length < DECLINED_WORD_MIN_LENGTH) {
    const capitalized = word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    const spellings = [capitalized, word.toUpperCase(), ...(isWholeName ? [] : [word])];

    return `(?-i:${spellings.join('|')})`;
  }

  const stem = word.replace(/[аяоеёиыйьую]$/iu, '');
  const softSignEnding = /ь$/iu.test(word) ? '|ь' : '';

  return `${stem}(?:${RUSSIAN_DECLENSION_ENDINGS}${softSignEnding})?`;
}

function playerNamePattern(name: string): string {
  const words = name.split(/(\s+|-)/u).map((part) => {
    if (part === '-') {
      return '-';
    }

    return /^\s+$/u.test(part) ? '\\s+' : nameWordPattern(part, part === name);
  });

  return `(?<![\\p{L}\\p{N}])${words.join('')}(?![\\p{L}\\p{N}])`;
}

export function replacePlayerName(text: string, userName: string): string {
  const name = userName.trim();

  if (!isReplaceableName(name)) {
    return text;
  }

  return text.replace(
    new RegExp(`(${DRAFT_PLACEHOLDER_PATTERN.source})|${playerNamePattern(name)}`, 'giu'),
    (_match, placeholder: string | undefined) => placeholder ?? '{{user}}',
  );
}
