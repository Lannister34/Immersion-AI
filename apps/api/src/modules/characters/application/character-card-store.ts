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

export type CharacterCardSummary = Pick<CharacterRecord, 'id' | 'name' | 'updatedAt'>;

export interface CharacterCardStore {
  list(): Promise<CharacterCardSummary[]>;
  findSummary(id: string): Promise<CharacterCardSummary | null>;
  read(id: string): Promise<CharacterRecord | null>;
  create(fields: CharacterFields, savedAt: string): Promise<CharacterRecord>;
  replace(id: string, fields: CharacterFields, savedAt: string): Promise<CharacterRecord>;
  delete(id: string): Promise<boolean>;
}
