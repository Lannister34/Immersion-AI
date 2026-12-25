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

interface PromptConditionalFrame {
  children: PromptTemplateNode[];
  condition: string;
  nodes: PromptTemplateNode[];
  opening: PromptTemplateToken | null;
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

function parseToken(template: string, token: PromptTemplateToken, stack: PromptConditionalFrame[]) {
  const currentFrame = stack[stack.length - 1]!;
  const currentNodes = currentFrame.nodes;
  const content = token.text.slice(2, -2).trim();

  if (content === '/if') {
    if (stack.length === 1) {
      throw parseErrorAt(template, 'stray-condition-end', token);
    }

    const frame = stack.pop()!;
    const parentNodes = stack[stack.length - 1]!.nodes;

    parentNodes.push({
      type: 'if',
      condition: frame.condition,
      canonicalKey: resolvePromptVariableKey(frame.condition),
      children: frame.children,
    });
    return;
  }

  if (content.startsWith('#if ')) {
    const condition = content.slice(4).trim();

    if (stack.length > 1) {
      throw parseErrorAt(template, 'nested-condition', token);
    }

    stack.push({
      condition,
      children: [],
      nodes: [],
      opening: token,
    });
    stack[stack.length - 1]!.nodes = stack[stack.length - 1]!.children;
    return;
  }

  currentNodes.push({
    type: 'variable',
    name: content,
    canonicalKey: resolvePromptVariableKey(content),
  });
}

export function parsePromptTemplate(template: string): ParsedPromptTemplate {
  const rootFrame: PromptConditionalFrame = {
    condition: '__root__',
    children: [],
    nodes: [],
    opening: null,
  };
  rootFrame.nodes = rootFrame.children;
  const stack: PromptConditionalFrame[] = [rootFrame];
  const tokenPattern = /\{\{#if [^}]+\}\}|\{\{\/if\}\}|\{\{[^}]+\}\}/g;
  let cursor = 0;

  for (const match of template.matchAll(tokenPattern)) {
    const index = match.index ?? 0;
    const token = match[0];
    const currentNodes = stack[stack.length - 1]!.nodes;

    pushText(currentNodes, template.slice(cursor, index));
    parseToken(template, { start: index, text: token }, stack);
    cursor = index + token.length;
  }

  pushText(stack[stack.length - 1]!.nodes, template.slice(cursor));

  const unclosed = stack[stack.length - 1]!.opening;

  if (unclosed) {
    throw parseErrorAt(template, 'unclosed-condition', unclosed);
  }

  return {
    nodes: rootFrame.children,
  };
}
