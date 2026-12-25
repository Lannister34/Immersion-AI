import {
  CharacterAvatarQuerySchema,
  CharacterDetailResponseSchema,
  ImportCharacterCardCommandSchema,
  SaveCharacterCommandSchema,
  UploadCharacterAvatarCommandSchema,
} from '@immersion/contracts/characters';
import type { FastifyPluginAsync } from 'fastify';

import type { Clock } from '../../../../platform/clock/clock.js';
import { matchesIfNoneMatch } from '../../../../platform/http/if-none-match.js';
import { parseRequest } from '../../../../platform/http/parse-request.js';
import type { LogPort } from '../../../../platform/logging/log-port.js';
import type { CharacterAvatarStore } from '../../application/character-avatar-store.js';
import type { CharacterCardStore } from '../../application/character-card-store.js';
import type { CharacterChatStatsPort } from '../../application/character-chat-stats.js';
import { deleteCharacter } from '../../application/delete-character.js';
import { deleteCharacterAvatar } from '../../application/delete-character-avatar.js';
import { getCharacter } from '../../application/get-character.js';
import { getCharacterAvatar } from '../../application/get-character-avatar.js';
import { importCharacterCard } from '../../application/import-character-card.js';
import { listCharacters } from '../../application/list-characters.js';
import { createCharacter, updateCharacter } from '../../application/save-character.js';
import { uploadCharacterAvatar } from '../../application/upload-character-avatar.js';
import { avatarCacheHeaders } from './avatar-cache-headers.js';
import { CharacterRouteParamsSchema } from './request-schemas.js';

export interface CharactersRoutesDependencies {
  readonly characterAvatars: CharacterAvatarStore;
  readonly characterCards: CharacterCardStore;
  readonly chatStats: CharacterChatStatsPort;
  readonly clock: Clock;
  readonly logger: LogPort;
}

export function createCharactersRoutes(dependencies: CharactersRoutesDependencies): FastifyPluginAsync {
  return async (app) => {
    app.get('/', async () => listCharacters(dependencies));

    app.post('/', async (request, reply) => {
      const command = parseRequest(SaveCharacterCommandSchema, request.body);
      const character = await createCharacter(command, dependencies);

      return reply.status(201).send(CharacterDetailResponseSchema.parse({ character }));
    });

    app.post('/import', async (request, reply) => {
      const command = parseRequest(ImportCharacterCardCommandSchema, request.body);
      const character = await importCharacterCard(command, dependencies);

      return reply.status(201).send(CharacterDetailResponseSchema.parse({ character }));
    });

    app.get('/:characterId', async (request) => {
      const { characterId } = parseRequest(CharacterRouteParamsSchema, request.params);
      const character = await getCharacter(characterId, dependencies);

      return CharacterDetailResponseSchema.parse({ character });
    });

    app.put('/:characterId', async (request) => {
      const { characterId } = parseRequest(CharacterRouteParamsSchema, request.params);
      const command = parseRequest(SaveCharacterCommandSchema, request.body);
      const character = await updateCharacter(characterId, command, dependencies);

      return CharacterDetailResponseSchema.parse({ character });
    });

    app.delete('/:characterId', async (request, reply) => {
      const { characterId } = parseRequest(CharacterRouteParamsSchema, request.params);
      await deleteCharacter(characterId, dependencies);

      return reply.status(204).send();
    });

    app.put('/:characterId/avatar', async (request) => {
      const { characterId } = parseRequest(CharacterRouteParamsSchema, request.params);
      const command = parseRequest(UploadCharacterAvatarCommandSchema, request.body);
      const character = await uploadCharacterAvatar(characterId, command, dependencies);

      return CharacterDetailResponseSchema.parse({ character });
    });

    app.delete('/:characterId/avatar', async (request, reply) => {
      const { characterId } = parseRequest(CharacterRouteParamsSchema, request.params);
      await deleteCharacterAvatar(characterId, dependencies);

      return reply.status(204).send();
    });

    app.get('/:characterId/avatar', async (request, reply) => {
      const { characterId } = parseRequest(CharacterRouteParamsSchema, request.params);
      const { v: requestedVersion } = parseRequest(CharacterAvatarQuerySchema, request.query);
      const avatar = await getCharacterAvatar(characterId, dependencies);
      const cacheHeaders = avatarCacheHeaders(avatar, requestedVersion);

      reply.headers({ ...cacheHeaders });
      if (matchesIfNoneMatch(request.headers['if-none-match'], cacheHeaders.ETag)) {
        return reply.status(304).send();
      }

      return reply.header('Content-Type', avatar.contentType).send(avatar.bytes);
    });
  };
}
