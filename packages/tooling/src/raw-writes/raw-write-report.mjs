export function describeRawWriteViolation(violation, allowListLabel) {
  const { call, file } = violation;
  if (violation.kind === 'unlisted') {
    return violation.lines.map(
      (line) => `${file}:${line}: raw-write: ${call} writes a file outside apps/api/src/platform/storage`,
    );
  }
  if (violation.kind === 'exceeds') {
    return [
      `${file}:${violation.lines.join(',')}: raw-write: ${violation.found} ${call} calls, ` +
        `but ${allowListLabel} allows ${violation.allowed}`,
    ];
  }
  return [
    `${allowListLabel}: ${file} allows ${violation.allowed} ${call} calls and has ${violation.found}; ` +
      'lower or remove the entry',
  ];
}

export function explainRawWriteGate(allowListLabel) {
  return (
    'A file under the data root is written through apps/api/src/platform/storage, so a crash never leaves half ' +
    `a file and a create never replaces one; a raw write that has to stay is listed in ${allowListLabel} with ` +
    'its reason, by the owner.'
  );
}
