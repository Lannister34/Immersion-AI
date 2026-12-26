export interface ScenarioFields {
  concept: string;
  content: string;
  firstMessage: string;
  name: string;
  tags: string[];
}

export interface ScenarioRecord extends ScenarioFields {
  createdAt: string | null;
  id: string;
  updatedAt: string;
}

export interface ScenarioFile {
  readonly bytes: Uint8Array;
  readonly fileName: string;
}

export interface ScenarioStore {
  list(): Promise<ScenarioRecord[]>;
  read(id: string): Promise<ScenarioRecord | null>;
  create(fields: ScenarioFields): Promise<ScenarioRecord>;
  importFile(file: ScenarioFile): Promise<ScenarioRecord>;
  update(id: string, change: (stored: ScenarioFields) => ScenarioFields): Promise<ScenarioRecord | null>;
  delete(id: string): Promise<boolean>;
}
