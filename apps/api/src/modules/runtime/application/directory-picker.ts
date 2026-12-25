export interface DirectoryPickOptions {
  readonly signal: AbortSignal;
}

export interface DirectoryPicker {
  pick(initialPath: string, options: DirectoryPickOptions): Promise<string | null>;
}
