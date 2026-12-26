export interface CharacterFields {
  description: string;
  exampleDialogue: string;
  firstMessage: string;
  name: string;
  personality: string;
  scenario: string;
  systemPrompt: string;
  tags: string[];
}

export interface CharacterRecord extends CharacterFields {
  createdAt: string | null;
  id: string;
  updatedAt: string;
}

export interface CharacterCardStore {
  list(): Promise<CharacterRecord[]>;
  resolveId(id: string): Promise<string | null>;
  read(id: string): Promise<CharacterRecord | null>;
  create(fields: CharacterFields): Promise<CharacterRecord>;
  update(id: string, change: (stored: CharacterFields) => CharacterFields): Promise<CharacterRecord | null>;
  delete(id: string): Promise<boolean>;
}
