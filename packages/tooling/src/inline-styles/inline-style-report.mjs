export function describeFixedInlineStyle(file, { line, property }) {
  return `${file}:${line}: inline-style: ${property} is fixed`;
}

export function explainInlineStyleGate() {
  return (
    'An inline style outranks every stylesheet rule, so it holds only a value computed at run time; a fixed value, ' +
    'or a choice between fixed values, is a class in apps/web/src/styles (ADR-0041, decision 4).'
  );
}
