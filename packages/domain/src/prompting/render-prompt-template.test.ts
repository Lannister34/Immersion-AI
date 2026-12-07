import { describe, expect, it } from 'vitest';
import { normalizePromptWhitespace } from './prompt-template.js';
import {
  isPromptVariableAlias,
  type PromptVariableValues,
  resolvePromptVariableKey,
} from './prompt-variable-registry.js';
import { MAX_RENDERED_TEMPLATE_LENGTH, renderPromptTemplate } from './render-prompt-template.js';

const legacyDefaultPromptEn = `Write {{char}}'s next reply in a collaborative roleplay between {{char}} and {{user}}.

{{char}}'s character card:
{{description}}
{{#if personality}}Personality: {{personality}}{{/if}}
{{#if scenario}}Scenario: {{scenario}}{{/if}}

{{#if userPersona}}[{{user}}'s persona: {{userPersona}}]{{/if}}

Guidelines:
- Write in third person; use *asterisks* for actions/narration, unformatted text for dialogue
- Match {{char}}'s vocabulary, speech patterns, and thinking to their age, background, and personality
- Never speak or act as {{user}}; never narrate {{user}}'s thoughts or actions`;

const legacyDefaultPromptRu = `Напиши следующую реплику {{char}} в совместной ролевой игре между {{char}} и {{user}}.

Карточка персонажа {{char}}:
{{description}}
{{#if personality}}Характер: {{personality}}{{/if}}
{{#if scenario}}Сценарий: {{scenario}}{{/if}}

{{#if userPersona}}[Персона {{user}}: {{userPersona}}]{{/if}}

Правила:
- Пиши от третьего лица; используй *звёздочки* для действий и повествования
- Никогда не говори и не действуй за {{user}}
- Всегда оставайся в образе`;

const everyAlias = '{{char}}{{user}}{{description}}{{personality}}{{scenario}}{{userPersona}}';

function countingValues(values: PromptVariableValues) {
  const reads = new Map<string, number>();
  const proxy = new Proxy(values, {
    get(target, property, receiver) {
      if (typeof property === 'string') {
        reads.set(property, (reads.get(property) ?? 0) + 1);
      }

      return Reflect.get(target, property, receiver);
    },
  });

  return { proxy, reads };
}

describe('renderPromptTemplate expansion bounds', () => {
  it('renders a mutually nesting card within MAX_RENDERED_TEMPLATE_LENGTH and names the truncated keys', () => {
    const scenario = 'Туман над гаванью. '.repeat(10);
    const result = renderPromptTemplate('{{description}}', {
      'character.description': '{{personality}}'.repeat(1300),
      'character.personality': '{{scenario}}'.repeat(1600),
      'scenario.content': scenario,
    });

    expect(result.output).toBe(scenario.repeat(1600).slice(0, MAX_RENDERED_TEMPLATE_LENGTH));
    expect(result.diagnostics.truncatedExpansions).toEqual(['character.personality', 'character.description']);
  });

  it('terminates on a card where every field references every field', () => {
    const fanOut = everyAlias.repeat(300);
    const result = renderPromptTemplate(fanOut, {
      'character.description': fanOut,
      'character.name': fanOut,
      'character.personality': fanOut,
      'scenario.content': fanOut,
      'user.name': fanOut,
      'user.persona': fanOut,
    });

    expect(result.output).toHaveLength(MAX_RENDERED_TEMPLATE_LENGTH);
    expect([...result.diagnostics.cyclicVariables].sort()).toEqual([
      'character.description',
      'character.name',
      'character.personality',
      'scenario.content',
      'user.name',
      'user.persona',
    ]);
    expect(result.diagnostics.truncatedExpansions).toContain('(template)');
  });

  it('renders nothing for a six-level fan-out chain with an empty leaf', () => {
    const result = renderPromptTemplate('{{userPersona}}'.repeat(12), {
      'character.description': '{{personality}}'.repeat(12),
      'character.name': '{{user}}'.repeat(12),
      'character.personality': '{{scenario}}'.repeat(12),
      'scenario.content': '{{char}}'.repeat(12),
      'user.name': '',
      'user.persona': '{{description}}'.repeat(12),
    });

    expect(result.output).toBe('');
    expect(result.diagnostics.truncatedExpansions).toEqual([]);
    expect(result.diagnostics.cyclicVariables).toEqual([]);
  });

  it('charges nested output once: a 150 000-character personality behind {{description}} renders whole', () => {
    const personality = 'ё'.repeat(150_000);
    const result = renderPromptTemplate('{{description}}', {
      'character.description': '{{personality}}',
      'character.personality': personality,
    });

    expect(result.output).toBe(personality);
    expect(result.diagnostics.truncatedExpansions).toEqual([]);
  });

  it('a template that renders each field once at the contract limits is not truncated', () => {
    const fields = '{{char}}|{{user}}|{{description}}|{{personality}}|{{scenario}}|{{userPersona}}';
    const preamble = 'П'.repeat(20_000 - fields.length);
    const values = {
      'character.description': 'd'.repeat(20_000),
      'character.name': 'Н'.repeat(200),
      'character.personality': 'p'.repeat(5_000),
      'scenario.content': 'с'.repeat(20_000),
      'user.name': 'u'.repeat(120),
      'user.persona': '😀'.repeat(10_000),
    };
    const result = renderPromptTemplate(preamble + fields, values);

    expect(result.output).toBe(
      [
        preamble + values['character.name'],
        values['user.name'],
        values['character.description'],
        values['character.personality'],
        values['scenario.content'],
        values['user.persona'],
      ].join('|'),
    );
    expect(result.diagnostics.truncatedExpansions).toEqual([]);
  });

  it('cuts an oversized plain field at the limit and names it', () => {
    const result = renderPromptTemplate('{{description}}', {
      'character.description': 'д'.repeat(MAX_RENDERED_TEMPLATE_LENGTH + 10),
    });

    expect(result.output).toBe('д'.repeat(MAX_RENDERED_TEMPLATE_LENGTH));
    expect(result.diagnostics.truncatedExpansions).toEqual(['character.description']);
  });

  it('never cuts a surrogate pair in half at the limit', () => {
    const atLimit = renderPromptTemplate(`${'a'.repeat(MAX_RENDERED_TEMPLATE_LENGTH - 2)}😀`, {});
    const overLimit = renderPromptTemplate(`${'a'.repeat(MAX_RENDERED_TEMPLATE_LENGTH - 1)}😀`, {});

    expect(atLimit.output).toHaveLength(MAX_RENDERED_TEMPLATE_LENGTH);
    expect(atLimit.diagnostics.truncatedExpansions).toEqual([]);
    expect(overLimit.output).toBe('a'.repeat(MAX_RENDERED_TEMPLATE_LENGTH - 1));
    expect(overLimit.diagnostics.truncatedExpansions).toEqual(['(template)']);
  });

  it('reads and expands each variable once per render however often it is referenced', () => {
    const { proxy, reads } = countingValues({
      'character.description': '{{personality}} и {{user}}',
      'character.personality': 'Упрямый',
      'user.name': 'Алекс',
    });
    const result = renderPromptTemplate('{{personality}} {{description}} {{description}}', proxy);

    expect(result.output).toBe('Упрямый Упрямый и Алекс Упрямый и Алекс');
    expect(Object.fromEntries(reads)).toEqual({
      'character.description': 1,
      'character.personality': 1,
      'user.name': 1,
    });
  });
});

describe('renderPromptTemplate alias resolution', () => {
  it('{{constructor}} is reported as unresolved and {{#if toString}} as an unknown condition', () => {
    const result = renderPromptTemplate(
      '{{constructor}}|{{__proto__}}|{{hasOwnProperty}}{{#if toString}}hidden{{/if}}{{#if valueOf}}hidden{{/if}}',
      { 'user.name': 'Alex' },
    );

    expect(result.output).toBe('{{constructor}}|{{__proto__}}|{{hasOwnProperty}}');
    expect(result.diagnostics.unresolvedVariables).toEqual(['constructor', '__proto__', 'hasOwnProperty']);
    expect(result.diagnostics.unknownConditions).toEqual(['toString', 'valueOf']);
  });

  it('resolves only the registry own aliases', () => {
    expect(isPromptVariableAlias('char')).toBe(true);
    expect(isPromptVariableAlias('constructor')).toBe(false);
    expect(isPromptVariableAlias('__proto__')).toBe(false);
    expect(resolvePromptVariableKey('toString')).toBeNull();
    expect(resolvePromptVariableKey('userPersona')).toBe('user.persona');
  });

  it('resolves legacy aliases to canonical variable keys', () => {
    expect(resolvePromptVariableKey('char')).toBe('character.name');
    expect(resolvePromptVariableKey('user')).toBe('user.name');
    expect(resolvePromptVariableKey('user.persona')).toBe('user.persona');
    expect(resolvePromptVariableKey('unknown')).toBeNull();
  });

  it('reports an unresolved variable once however often it appears', () => {
    const result = renderPromptTemplate(
      '{{mood}} {{mood}} {{description}}{{#if weather}}a{{/if}}{{#if weather}}b{{/if}}',
      {
        'character.description': '{{mood}}',
      },
    );

    expect(result.output).toBe('{{mood}} {{mood}} {{mood}}');
    expect(result.diagnostics.unresolvedVariables).toEqual(['mood']);
    expect(result.diagnostics.unknownConditions).toEqual(['weather']);
  });
});

describe('renderPromptTemplate cycles', () => {
  it('expands a self-referencing value once and reports the cycle', () => {
    const result = renderPromptTemplate('{{user}}', {
      'user.name': '{{user}} и {{user}}',
    });

    expect(result.output).toBe('{{user}} и {{user}} и {{user}} и {{user}}');
    expect(result.diagnostics.cyclicVariables).toEqual(['user.name']);
  });

  it('reuses the memoized expansion of a key reached first through a cycle', () => {
    const result = renderPromptTemplate('{{user}}/{{scenario}}', {
      'scenario.content': '{{user}}',
      'user.name': '{{scenario}}',
    });

    expect(result.output).toBe('{{scenario}}/{{scenario}}');
    expect(result.diagnostics.cyclicVariables).toEqual(['user.name']);
  });
});

describe('renderPromptTemplate example dialogue variable', () => {
  const exampleDialogue = '<START>\n{{user}}: Привет.\n{{char}}: Здравствуй, {{user}}.';

  it('renders {{mesExample}} and {{character.exampleDialogue}} with the macros inside the value expanded', () => {
    const result = renderPromptTemplate('{{mesExample}}|{{character.exampleDialogue}}', {
      'character.exampleDialogue': exampleDialogue,
      'character.name': 'Эмбер',
      'user.name': 'Миша',
    });
    const rendered = '<START>\nМиша: Привет.\nЭмбер: Здравствуй, Миша.';

    expect(result.output).toBe(`${rendered}|${rendered}`);
    expect(result.diagnostics.unresolvedVariables).toEqual([]);
  });

  it('drops a {{#if mesExample}} block when the card has no example dialogue', () => {
    const template = 'A{{#if mesExample}}\nExamples: {{mesExample}}{{/if}}';

    expect(renderPromptTemplate(template, { 'character.exampleDialogue': '' }).output).toBe('A');
    expect(renderPromptTemplate(template, {}).output).toBe('A');
  });

  it('resolves the mesExample alias to character.exampleDialogue', () => {
    expect(isPromptVariableAlias('mesExample')).toBe(true);
    expect(resolvePromptVariableKey('mesExample')).toBe('character.exampleDialogue');
    expect(resolvePromptVariableKey('character.exampleDialogue')).toBe('character.exampleDialogue');
  });
});

describe('renderPromptTemplate', () => {
  it('keeps plain text templates stable through parse and render', () => {
    const result = renderPromptTemplate('Static prompt body.', {});

    expect(result.output).toBe('Static prompt body.');
    expect(result.diagnostics).toEqual({
      cyclicVariables: [],
      invalidVariableTemplates: [],
      truncatedExpansions: [],
      unknownConditions: [],
      unresolvedVariables: [],
    });
  });

  it('renders legacy placeholders and canonical placeholders in one template', () => {
    const result = renderPromptTemplate('Привет, {{user}}. Это {{char}}. {{character.description}}', {
      'character.description': 'Детектив в плаще.',
      'character.name': 'Морган',
      'user.name': 'Алекс',
    });

    expect(result.output).toBe('Привет, Алекс. Это Морган. Детектив в плаще.');
    expect(result.diagnostics).toEqual({
      cyclicVariables: [],
      invalidVariableTemplates: [],
      truncatedExpansions: [],
      unknownConditions: [],
      unresolvedVariables: [],
    });
  });

  it('renders conditional blocks for present values from canonical and legacy names', () => {
    const legacyResult = renderPromptTemplate('{{#if userPersona}}[Персона: {{userPersona}}]{{/if}}', {
      'user.persona': 'Опытный переговорщик',
    });
    const canonicalResult = renderPromptTemplate('{{#if user.persona}}[Persona: {{user.name}}]{{/if}}', {
      'user.name': 'Alex',
      'user.persona': 'Negotiator',
    });

    expect(legacyResult.output).toBe('[Персона: Опытный переговорщик]');
    expect(canonicalResult.output).toBe('[Persona: Alex]');
  });

  it('treats undefined, null, and empty string as falsy for conditionals', () => {
    const valuesList = [{}, { 'user.persona': null }, { 'user.persona': undefined }, { 'user.persona': '' }];

    for (const values of valuesList) {
      const result = renderPromptTemplate('A{{#if userPersona}}B{{/if}}C', values);

      expect(result.output).toBe('AC');
    }
  });

  it('treats whitespace-only values as truthy to preserve legacy behavior', () => {
    const result = renderPromptTemplate('A{{#if userPersona}}B{{/if}}C', {
      'user.persona': '   ',
    });

    expect(result.output).toBe('ABC');
  });

  it('preserves unknown variables and records diagnostics', () => {
    const result = renderPromptTemplate('Hello {{future.variable}} and {{user}}', {
      'user.name': 'Alex',
    });

    expect(result.output).toBe('Hello {{future.variable}} and Alex');
    expect(result.diagnostics.unresolvedVariables).toEqual(['future.variable']);
  });

  it('drops unknown conditional blocks and records diagnostics', () => {
    const result = renderPromptTemplate('Before{{#if future.variable}} hidden {{/if}}After', {
      'user.name': 'Alex',
    });

    expect(result.output).toBe('BeforeAfter');
    expect(result.diagnostics.unknownConditions).toEqual(['future.variable']);
  });

  it('renders nested placeholders inside scenario content for legacy compatibility', () => {
    const result = renderPromptTemplate('{{scenario}}', {
      'character.name': 'Морган',
      'scenario.content': '{{user}} заходит в кабинет. {{char}} уже ждёт.',
      'user.name': 'Алекс',
    });

    expect(result.output).toBe('Алекс заходит в кабинет. Морган уже ждёт.');
  });

  it('records cyclic variable expansion instead of silently leaking unresolved placeholders', () => {
    const result = renderPromptTemplate('{{user}}', {
      'scenario.content': '{{user}}',
      'user.name': '{{scenario}}',
    });

    expect(result.output).toBe('{{scenario}}');
    expect(result.diagnostics.cyclicVariables).toEqual(['user.name']);
  });

  it('preserves malformed template syntax inside variable values and records diagnostics', () => {
    const result = renderPromptTemplate('{{scenario}}', {
      'scenario.content': 'Intro {{#if user}}broken',
      'user.name': 'Alex',
    });

    expect(result.output).toBe('Intro {{#if user}}broken');
    expect(result.diagnostics.invalidVariableTemplates).toEqual(['scenario.content']);
  });

  it('matches the current english default template rendering after whitespace normalization', () => {
    const result = renderPromptTemplate(legacyDefaultPromptEn, {
      'character.description': 'A sharp-eyed detective in a rain-soaked coat.',
      'character.name': 'Morgan',
      'character.personality': 'Dry, observant, relentless.',
      'scenario.content': '{{user}} arrives for a late-night interrogation with {{char}}.',
      'user.name': 'Alex',
      'user.persona': 'An anxious witness',
    });

    expect(
      normalizePromptWhitespace(result.output),
    ).toBe(`Write Morgan's next reply in a collaborative roleplay between Morgan and Alex.

Morgan's character card:
A sharp-eyed detective in a rain-soaked coat.
Personality: Dry, observant, relentless.
Scenario: Alex arrives for a late-night interrogation with Morgan.

[Alex's persona: An anxious witness]

Guidelines:
- Write in third person; use *asterisks* for actions/narration, unformatted text for dialogue
- Match Morgan's vocabulary, speech patterns, and thinking to their age, background, and personality
- Never speak or act as Alex; never narrate Alex's thoughts or actions`);
  });

  it('matches the current russian default template rendering after whitespace normalization', () => {
    const result = renderPromptTemplate(legacyDefaultPromptRu, {
      'character.description': 'Частный детектив в промокшем плаще.',
      'character.name': 'Морган',
      'character.personality': 'Сухой, наблюдательный, упрямый.',
      'scenario.content': '{{user}} приходит на ночной допрос к {{char}}.',
      'user.name': 'Алекс',
      'user.persona': 'Нервный свидетель',
    });

    expect(
      normalizePromptWhitespace(result.output),
    ).toBe(`Напиши следующую реплику Морган в совместной ролевой игре между Морган и Алекс.

Карточка персонажа Морган:
Частный детектив в промокшем плаще.
Характер: Сухой, наблюдательный, упрямый.
Сценарий: Алекс приходит на ночной допрос к Морган.

[Персона Алекс: Нервный свидетель]

Правила:
- Пиши от третьего лица; используй *звёздочки* для действий и повествования
- Никогда не говори и не действуй за Алекс
- Всегда оставайся в образе`);
  });

  it('renders character custom prompts that only use user and char placeholders', () => {
    const result = renderPromptTemplate('{{char}} смотрит на {{user}} и молчит.', {
      'character.name': 'Морган',
      'user.name': 'Алекс',
    });

    expect(result.output).toBe('Морган смотрит на Алекс и молчит.');
  });

  it('treats unsupported else syntax as an unresolved variable token', () => {
    const result = renderPromptTemplate('A {{else}} B', {});

    expect(result.output).toBe('A {{else}} B');
    expect(result.diagnostics.unresolvedVariables).toEqual(['else']);
  });
});
