export type PromptTemplateDefect = 'nested-condition' | 'stray-condition-end' | 'unclosed-condition';

const DEFECT_MESSAGES: Readonly<Record<PromptTemplateDefect, string>> = {
  'nested-condition': 'A {{#if ...}} block opens inside another one, and nested blocks are not supported.',
  'stray-condition-end': 'Unexpected {{/if}} without a matching {{#if ...}} block.',
  'unclosed-condition': 'An {{#if ...}} block is not closed.',
};

export class PromptTemplateParseError extends Error {
  readonly #nearText: string;

  constructor(
    readonly defect: PromptTemplateDefect,
    nearText: string,
  ) {
    super(DEFECT_MESSAGES[defect]);
    this.name = 'PromptTemplateParseError';
    this.#nearText = nearText;
  }

  get nearText(): string {
    return this.#nearText;
  }
}
