import { excerptAroundToken } from './excerpt-around-token.js';
import { type PromptTemplateDefect, PromptTemplateParseError } from './prompt-template-parse-error.js';
import { type PromptVariableKey, resolvePromptVariableKey } from './prompt-variable-registry.js';

export interface PromptTextNode {
  type: 'text';
  value: string;
}

export interface PromptVariableNode {
  canonicalKey: PromptVariableKey | null;
  name: string;
  type: 'variable';
}

export interface PromptConditionalNode {
  canonicalKey: PromptVariableKey | null;
  condition: string;
  children: PromptTemplateNode[];
  type: 'if';
}

export type PromptTemplateNode = PromptTextNode | PromptVariableNode | PromptConditionalNode;

export interface ParsedPromptTemplate {
  nodes: PromptTemplateNode[];
}

interface PromptTemplateToken {
  start: number;
  text: string;
}

interface OpenPromptCondition {
  readonly children: PromptTemplateNode[];
  readonly condition: string;
  readonly opening: PromptTemplateToken;
}

interface PromptTemplateParseState {
  readonly root: PromptTemplateNode[];
  open: OpenPromptCondition | null;
}

export function normalizePromptWhitespace(value: string): string {
  return value.replace(/\n{3,}/g, '\n\n').trim();
}

function pushText(nodes: PromptTemplateNode[], value: string) {
  if (value.length === 0) {
    return;
  }

  nodes.push({
    type: 'text',
    value,
  });
}

function parseErrorAt(template: string, defect: PromptTemplateDefect, token: PromptTemplateToken) {
  return new PromptTemplateParseError(defect, excerptAroundToken(template, token.start, token.text.length));
}

function currentNodes({ open, root }: PromptTemplateParseState): PromptTemplateNode[] {
  return open?.children ?? root;
}

function parseToken(template: string, token: PromptTemplateToken, state: PromptTemplateParseState) {
  const content = token.text.slice(2, -2).trim();

  if (content === '/if') {
    if (state.open === null) {
      throw parseErrorAt(template, 'stray-condition-end', token);
    }

    const { children, condition } = state.open;

    state.root.push({
      type: 'if',
      condition,
      canonicalKey: resolvePromptVariableKey(condition),
      children,
    });
    state.open = null;
    return;
  }

  if (content.startsWith('#if ')) {
    if (state.open !== null) {
      throw parseErrorAt(template, 'nested-condition', token);
    }

    state.open = { children: [], condition: content.slice(4).trim(), opening: token };
    return;
  }

  currentNodes(state).push({
    type: 'variable',
    name: content,
    canonicalKey: resolvePromptVariableKey(content),
  });
}

export function parsePromptTemplate(template: string): ParsedPromptTemplate {
  const state: PromptTemplateParseState = { open: null, root: [] };
  const tokenPattern = /\{\{#if [^}]+\}\}|\{\{\/if\}\}|\{\{[^}]+\}\}/g;
  let cursor = 0;

  for (const match of template.matchAll(tokenPattern)) {
    const index = match.index ?? 0;
    const token = match[0];

    pushText(currentNodes(state), template.slice(cursor, index));
    parseToken(template, { start: index, text: token }, state);
    cursor = index + token.length;
  }

  pushText(currentNodes(state), template.slice(cursor));

  if (state.open !== null) {
    throw parseErrorAt(template, 'unclosed-condition', state.open.opening);
  }

  return {
    nodes: state.root,
  };
}
