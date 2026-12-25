import type { VisionSupport } from '@immersion/contracts/generation';
import type { ProviderApiKind } from '@immersion/contracts/providers';

interface CloudVisionCatalog {
  readonly kind: 'catalog';
  readonly vision: ReadonlySet<string>;
  readonly snapshotDate: RegExp;
  readonly textOnly: readonly RegExp[];
}

type VisionSource = { readonly kind: 'probe' } | CloudVisionCatalog;

const openAiCatalog: CloudVisionCatalog = {
  kind: 'catalog',
  vision: new Set([
    'chat-latest',
    'chatgpt-4o-latest',
    'gpt-4-turbo',
    'gpt-4.1',
    'gpt-4.1-mini',
    'gpt-4.1-nano',
    'gpt-4.5-preview',
    'gpt-4o',
    'gpt-4o-mini',
    'gpt-5',
    'gpt-5-chat-latest',
    'gpt-5-mini',
    'gpt-5-nano',
    'gpt-5.1',
    'gpt-5.1-chat-latest',
    'gpt-5.2',
    'gpt-5.2-chat-latest',
    'gpt-5.3-chat-latest',
    'gpt-5.4',
    'gpt-5.4-mini',
    'gpt-5.4-nano',
    'gpt-5.5',
    'gpt-5.6',
    'gpt-5.6-luna',
    'gpt-5.6-sol',
    'gpt-5.6-terra',
    'gpt-6-astra',
    'gpt-6-luna',
    'gpt-6-sol',
    'gpt-6.1-sol',
    'gpt-6.1-terra',
    'gpt-6.2-astra',
    'gpt-6.2-sol',
    'gpt-6.3-astra',
    'o1',
    'o3',
    'o4-mini',
  ]),
  snapshotDate: /-\d{4}-\d{2}-\d{2}$/u,
  textOnly: [/^gpt-3\.5/u, /^text-/u, /^davinci/u, /^babbage/u],
};

const anthropicCatalog: CloudVisionCatalog = {
  kind: 'catalog',
  vision: new Set([
    'claude-3-5-sonnet',
    'claude-3-5-sonnet-latest',
    'claude-3-7-sonnet',
    'claude-3-7-sonnet-latest',
    'claude-3-haiku',
    'claude-3-opus',
    'claude-3-opus-latest',
    'claude-3-sonnet',
    'claude-fable-5',
    'claude-fable-5-1',
    'claude-fable-5-2',
    'claude-haiku-4-5',
    'claude-haiku-5-5',
    'claude-mythos-5',
    'claude-mythos-5-1',
    'claude-mythos-5-2',
    'claude-mythos-preview',
    'claude-opus-4',
    'claude-opus-4-1',
    'claude-opus-4-5',
    'claude-opus-4-6',
    'claude-opus-4-7',
    'claude-opus-4-8',
    'claude-opus-5',
    'claude-opus-5-5',
    'claude-opus-5-6',
    'claude-sonnet-4',
    'claude-sonnet-4-5',
    'claude-sonnet-4-6',
    'claude-sonnet-5',
    'claude-sonnet-5-5',
    'claude-sonnet-5-6',
  ]),
  snapshotDate: /-\d{8}$/u,
  textOnly: [/^claude-2/u, /^claude-instant/u],
};

export const visionSourceByApiKind: Readonly<Record<ProviderApiKind, VisionSource>> = {
  anthropic: anthropicCatalog,
  'openai-cloud': openAiCatalog,
  'openai-compatible': { kind: 'probe' },
};

export function resolveCatalogVisionSupport(catalog: CloudVisionCatalog, model: string | null): VisionSupport {
  if (model === null) {
    return 'unknown';
  }

  if (catalog.textOnly.some((pattern) => pattern.test(model))) {
    return 'unsupported';
  }

  return catalog.vision.has(model.replace(catalog.snapshotDate, '')) ? 'supported' : 'unknown';
}
