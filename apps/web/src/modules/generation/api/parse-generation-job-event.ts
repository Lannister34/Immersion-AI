import { type GenerationJobEvent, GenerationJobEventSchema } from '@immersion/contracts/generation';

export interface InvalidGenerationJobEvent {
  reason: string;
  type: GenerationJobEvent['type'];
}

export type ParsedGenerationJobEvent =
  | { event: GenerationJobEvent; ok: true }
  | { invalid: InvalidGenerationJobEvent; ok: false };

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function parseGenerationJobEvent(type: GenerationJobEvent['type'], text: string): ParsedGenerationJobEvent {
  const payload = parseJson(text);
  if (payload === undefined) {
    return { invalid: { reason: 'the data is not JSON', type }, ok: false };
  }

  const parsed = GenerationJobEventSchema.safeParse(payload);
  if (!parsed.success) {
    const paths = parsed.error.issues.map((issue) => issue.path.map(String).join('.') || '(root)');
    return { invalid: { reason: `the contract refuses ${paths.join(', ')}`, type }, ok: false };
  }

  return { event: parsed.data, ok: true };
}
