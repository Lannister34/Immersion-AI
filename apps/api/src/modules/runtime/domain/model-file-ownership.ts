export interface OwnedModelFileCandidate {
  readonly path: string;
  readonly folderDepth: number;
  readonly sourceIndex: number;
}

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
  identify: (filePath: string) => string,
): TCandidate[] {
  const owners = new Map<string, TCandidate>();

  for (const candidate of candidates) {
    const identity = identify(candidate.path);
    const current = owners.get(identity);

    if (current === undefined || outranks(candidate, current)) {
      owners.set(identity, candidate);
    }
  }

  return [...owners.values()];
}
