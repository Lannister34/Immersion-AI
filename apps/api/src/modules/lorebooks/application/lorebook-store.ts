export interface LorebookEntryFields {
  content: string;
  enabled: boolean;
  keys: string[];
  priority: number;
}

export interface LorebookFields {
  entries: LorebookEntryFields[];
  name: string;
  tags: string[];
}

export interface LorebookRecord extends LorebookFields {
  createdAt: string | null;
  id: string;
  updatedAt: string;
}

export interface LorebookStore {
  list(): Promise<LorebookRecord[]>;
  read(id: string): Promise<LorebookRecord | null>;
  create(fields: LorebookFields): Promise<LorebookRecord>;
  replace(id: string, fields: LorebookFields): Promise<LorebookRecord | null>;
  delete(id: string): Promise<boolean>;
}
