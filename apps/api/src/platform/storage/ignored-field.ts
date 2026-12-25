export interface IgnoredListEntry {
  readonly path: string;
  readonly entry: unknown;
}

export type IgnoredField = string | IgnoredListEntry;
