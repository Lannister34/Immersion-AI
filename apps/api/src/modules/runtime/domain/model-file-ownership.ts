export interface OwnedModelFileCandidate {
  readonly path: string;
  readonly identity: string;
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

export function pickModelFileOwners<TCandidate extends OwnedModelFileCandidate>(
  candidates: readonly TCandidate[],
): OwnedModelFile<TCandidate>[] {
  const owners = new Map<string, OwnedModelFile<TCandidate>>();

  for (const candidate of candidates) {
    const current = owners.get(candidate.identity);
    const owner = current === undefined || outranks(candidate, current) ? candidate : current;

    owners.set(candidate.identity, {
      ...owner,
      reachablePaths: [...(current?.reachablePaths ?? []), candidate.path],
    });
  }

  return [...owners.values()];
}
