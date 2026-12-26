export interface LorebookEntryFields {
  content: string;
  enabled: boolean;
  keys: string[];
  priority: number;
}

export interface LorebookEntryEdit extends LorebookEntryFields {
  id?: string | null | undefined;
}

export interface LorebookEntryRecord extends LorebookEntryFields {
  id: string;
}

export interface LorebookFields {
  entries: LorebookEntryEdit[];
  name: string;
  tags: string[];
}

export interface LorebookRecord extends LorebookFields {
  createdAt: string | null;
  entries: LorebookEntryRecord[];
  id: string;
  updatedAt: string;
}

export interface LorebookFile {
  readonly bytes: Uint8Array;
  readonly fileName: string;
}

export interface LorebookStore {
  list(): Promise<LorebookRecord[]>;
  read(id: string): Promise<LorebookRecord | null>;
  create(fields: LorebookFields): Promise<LorebookRecord>;
  importFile(file: LorebookFile): Promise<LorebookRecord>;
  update(id: string, fields: LorebookFields): Promise<LorebookRecord | null>;
  delete(id: string): Promise<boolean>;
}
