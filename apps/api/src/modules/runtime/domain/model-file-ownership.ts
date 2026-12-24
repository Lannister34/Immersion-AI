import { groupByKey } from './group-by-key.js';

export interface OwnedModelFileCandidate {
  readonly name: string;
  readonly path: string;
  readonly identity: string;
  readonly realIdentity: string;
  readonly folderDepth: number;
  readonly sourceIndex: number;
}

export type OwnedModelFile<TCandidate extends OwnedModelFileCandidate> = TCandidate & {
  readonly reachablePaths: readonly string[];
};

export const SINGLE_LEVEL_SCAN_DEPTH = 1;

function ownershipRank(candidate: OwnedModelFileCandidate): readonly [number, number] {
  return [candidate.folderDepth > SINGLE_LEVEL_SCAN_DEPTH ? 1 : 0, candidate.sourceIndex];
}

function outranks(candidate: OwnedModelFileCandidate, current: OwnedModelFileCandidate): boolean {
  const [candidateReach, candidateSource] = ownershipRank(candidate);
  const [currentReach, currentSource] = ownershipRank(current);

  return candidateReach !== currentReach ? candidateReach < currentReach : candidateSource < currentSource;
}

function highestRanked<TCandidate extends OwnedModelFileCandidate>(candidates: readonly TCandidate[]): TCandidate {
  return candidates.reduce((current, candidate) => (outranks(candidate, current) ? candidate : current));
}

export function pickModelFileOwners<TCandidate extends OwnedModelFileCandidate>(
  candidates: readonly TCandidate[],
): OwnedModelFile<TCandidate>[] {
  const owners = groupByKey(candidates, (candidate) => candidate.identity).map(highestRanked);
  const linkedOwners = groupByKey(owners, (owner) => JSON.stringify([owner.realIdentity, owner.name]));

  return linkedOwners.map((sameFile) => ({
    ...highestRanked(sameFile),
    reachablePaths: sameFile.map((owner) => owner.path),
  }));
}
