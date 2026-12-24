import { describe, expect, it } from 'vitest';

import { replacePlayerName } from './replace-player-name.js';

describe('replacePlayerName', () => {
  it('still leaves верно alone for Вера', () => {
    const text = 'Вера сказала верно, что ездить верхом весело. Веру видели у ворот, а с Верой шли домой.';

    expect(replacePlayerName(text, 'Вера')).toBe(
      '{{user}} сказала верно, что ездить верхом весело. {{user}} видели у ворот, а с {{user}} шли домой.',
    );
  });

  it('replaces the undeclined Игорь as well as its declined forms, and leaves верь alone for Вера', () => {
    expect(replacePlayerName('Игорь пришёл. Дай Игорю чай, посиди с Игорем.', 'Игорь')).toBe(
      '{{user}} пришёл. Дай {{user}} чай, посиди с {{user}}.',
    );
    expect(replacePlayerName('Верь мне, Вера.', 'Вера')).toBe('Верь мне, {{user}}.');
  });

  it('keeps exact word-boundary matching for non-Cyrillic names', () => {
    expect(replacePlayerName('Anna and Annabelle met Anna.', 'Anna')).toBe('{{user}} and Annabelle met {{user}}.');
  });

  it('replaces a two-letter Cyrillic name such as Ян (JS \\b is ASCII-only)', () => {
    expect(replacePlayerName('Ян пришёл. Янтарь блестел. «ЯН!»', 'Ян')).toBe(
      '{{user}} пришёл. Янтарь блестел. «{{user}}!»',
    );
  });

  it('leaves the particle ли alone for the name Ли', () => {
    expect(replacePlayerName('Едва ли Ли придёт.', 'Ли')).toBe('Едва ли {{user}} придёт.');
  });

  it('leaves the particle ли alone for a name typed as ли', () => {
    expect(replacePlayerName('Едва ли Ли придёт.', 'ли')).toBe('Едва ли {{user}} придёт.');
  });

  it.each([
    ['Шарль де Голль', 'Шарль де Голль вошёл. Он ждал Шарля де Голля.', '{{user}} вошёл. Он ждал {{user}}.'],
    ['Салах ад-Дин', 'Салах ад-Дин вошёл. САЛАХ АД-ДИН!', '{{user}} вошёл. {{user}}!'],
    ['Мастер на Час', 'Мастер на Час вошёл.', '{{user}} вошёл.'],
    ['Ло де Ли', 'Ло де Ли вошёл.', '{{user}} вошёл.'],
  ])('replaces %s with its lowercase short word', (name, text, expected) => {
    expect(replacePlayerName(text, name)).toBe(expected);
  });

  it('leaves the preposition с alone for the name Анна С', () => {
    expect(replacePlayerName('Анна С вошла. Анна с подругой ушла.', 'Анна С')).toBe(
      '{{user}} вошла. Анна с подругой ушла.',
    );
  });

  it('replaces every declined word of Мария Ивановна', () => {
    const text = 'Мария Ивановна ждёт. Он писал Марии Ивановне и гулял с Марией\nИвановной.';

    expect(replacePlayerName(text, 'Мария Ивановна')).toBe('{{user}} ждёт. Он писал {{user}} и гулял с {{user}}.');
  });

  it('replaces Анна-Мария', () => {
    expect(replacePlayerName('Анна-Мария здесь. Он любит Анну-Марию.', 'Анна-Мария')).toBe(
      '{{user}} здесь. Он любит {{user}}.',
    );
  });

  it('replaces a name written between Markdown underscores', () => {
    expect(replacePlayerName('_Вера улыбается_, _Anna_', 'Вера')).toBe('_{{user}} улыбается_, _Anna_');
    expect(replacePlayerName('_Anna_', 'Anna')).toBe('_{{user}}_');
  });

  it('leaves existing placeholders alone when the player is called User or Char', () => {
    expect(replacePlayerName('{{user}} и {{char}} ждут. User молчит.', 'User')).toBe(
      '{{user}} и {{char}} ждут. {{user}} молчит.',
    );
    expect(replacePlayerName('{{char}} видит: Char молчит.', 'Char')).toBe('{{char}} видит: {{user}} молчит.');
  });

  it.each([
    ['C++', 'C++ и CC', '{{user}} и CC'],
    ['A.B', 'A.B и AxB', '{{user}} и AxB'],
    ['(Рекс', '(Рекс и Рекс', '{{user}} и Рекс'],
    ['О’Нил', 'О’Нил и Нил', '{{user}} и Нил'],
  ])('reads the characters of %s literally', (name, text, expected) => {
    expect(replacePlayerName(text, name)).toBe(expected);
  });

  it.each(['', '  ', '-', '- -', '***', 'Я'])('changes nothing for the name "%s"', (name) => {
    const text = 'Я - кто-то  *** и я.';

    expect(replacePlayerName(text, name)).toBe(text);
  });
});
