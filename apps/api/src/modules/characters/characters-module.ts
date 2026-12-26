import type { CharacterDetailDto } from '@immersion/contracts/characters';
import type { FastifyPluginAsync } from 'fastify';

import { findCharacter } from './application/find-character.js';
import { getReadableCharacter } from './application/get-readable-character.js';
import { type CharactersRoutesDependencies, createCharactersRoutes } from './interface/http/routes.js';

export type CharactersModuleDependencies = CharactersRoutesDependencies;

export interface CharactersModule {
  readonly routes: FastifyPluginAsync;
  findCharacter(characterId: string): Promise<CharacterDetailDto | null>;
  getCharacter(characterId: string): Promise<CharacterDetailDto>;
}

export function createCharactersModule(dependencies: CharactersModuleDependencies): CharactersModule {
  return {
    routes: createCharactersRoutes(dependencies),
    findCharacter: (characterId) => findCharacter(characterId, dependencies),
    getCharacter: (characterId) => getReadableCharacter(characterId, dependencies),
  };
}
