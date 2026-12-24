export interface DirectoryPicker {
  pick(initialPath: string): Promise<string | null>;
}
