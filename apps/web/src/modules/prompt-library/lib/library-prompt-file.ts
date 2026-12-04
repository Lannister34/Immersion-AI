import { type CreateLibraryPromptCommand, CreateLibraryPromptCommandSchema } from '@immersion/contracts/prompt-library';

export interface LibraryPromptFile {
  keepWorldNotes: boolean;
  name: string;
  text: string;
}

export class LibraryPromptFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LibraryPromptFileError';
  }
}

const IMPORT_MAX_BYTES = 512 * 1024;

export function assertImportableLibraryPromptFile(file: Pick<File, 'size'>): void {
  if (file.size > IMPORT_MAX_BYTES) {
    throw new LibraryPromptFileError('Файл больше 512 КБ — это не похоже на промпт.');
  }
}

function baseNameOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

function isJsonFile(fileName: string): boolean {
  return fileName.toLowerCase().endsWith('.json');
}

function fieldsFromJson(raw: string, fileName: string): LibraryPromptFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new LibraryPromptFileError('Файл .json не читается: проверьте, что это JSON.');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new LibraryPromptFileError('Файл промпта должен содержать JSON-объект с полями name и text.');
  }
  const record = parsed as Record<string, unknown>;
  return {
    keepWorldNotes: record.keepWorldNotes === true,
    name: typeof record.name === 'string' && record.name.trim().length > 0 ? record.name : baseNameOf(fileName),
    text: typeof record.text === 'string' ? record.text : '',
  };
}

export function parseLibraryPromptFile(raw: string, fileName: string): CreateLibraryPromptCommand {
  const fields = isJsonFile(fileName)
    ? fieldsFromJson(raw, fileName)
    : { keepWorldNotes: false, name: baseNameOf(fileName), text: raw };
  const parsed = CreateLibraryPromptCommandSchema.safeParse(fields);
  if (!parsed.success) {
    throw new LibraryPromptFileError(
      fields.text.trim().length === 0
        ? 'В файле нет текста промпта.'
        : 'Промпт не подходит: имя до 200 символов, текст до 20 000.',
    );
  }
  return parsed.data;
}

export function serializeLibraryPromptFile(prompt: LibraryPromptFile): string {
  const fields = { name: prompt.name, text: prompt.text, ...(prompt.keepWorldNotes ? { keepWorldNotes: true } : {}) };
  return `${JSON.stringify(fields, null, 2)}\n`;
}

export function libraryPromptFileName(name: string): string {
  const safe = Array.from(name.trim(), (character) => (/[\\/:*?"<>|\p{Cc}]/u.test(character) ? '_' : character))
    .slice(0, 120)
    .join('');
  return `${safe || 'prompt'}.json`;
}
