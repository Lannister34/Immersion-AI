import { charactersProblems } from '../modules/characters/index.js';
import { chatsProblems } from '../modules/chats/index.js';
import { generationProblems } from '../modules/generation/index.js';
import { lorebooksProblems } from '../modules/lorebooks/index.js';
import { promptLibraryProblems } from '../modules/prompt-library/index.js';
import { promptingProblems } from '../modules/prompting/index.js';
import { providersProblems } from '../modules/providers/index.js';
import { runtimeProblems } from '../modules/runtime/index.js';
import { scenariosProblems } from '../modules/scenarios/index.js';
import { settingsProblems } from '../modules/settings/index.js';
import { platformProblems } from '../platform/http/platform-problems.js';
import { createProblemTable, type ProblemTable } from '../platform/http/problem-table.js';

export const apiProblems: ProblemTable = createProblemTable(
  platformProblems,
  charactersProblems,
  lorebooksProblems,
  scenariosProblems,
  promptLibraryProblems,
  chatsProblems,
  settingsProblems,
  providersProblems,
  runtimeProblems,
  promptingProblems,
  generationProblems,
);
