import { causeOf } from '../errors/cause-of.mjs';
import { RAW_WRITE_CALLS } from './raw-write-calls.mjs';
import { RawWriteGateError } from './raw-write-gate-error.mjs';

const RAW_WRITE_CATEGORIES = ['transitional', 'permanent'];
const ENTRY_KEYS = ['call', 'count', 'file', 'reason'];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasExactKeys(value, keys) {
  const actual = Object.keys(value).sort();
  return actual.length === keys.length && actual.every((key, index) => key === keys[index]);
}

function parseEntry(entry, category, index) {
  const where = `${category}[${index}]`;
  if (!isPlainObject(entry) || !hasExactKeys(entry, ENTRY_KEYS)) {
    throw new RawWriteGateError(`${where} must hold exactly ${ENTRY_KEYS.join(', ')}`);
  }
  const { call, count, file, reason } = entry;
  if (typeof file !== 'string' || file.length === 0) throw new RawWriteGateError(`${where}.file must name a file`);
  if (!RAW_WRITE_CALLS.has(call)) {
    throw new RawWriteGateError(`${where}.call must be one of ${[...RAW_WRITE_CALLS].join(', ')}`);
  }
  if (!Number.isInteger(count) || count < 1) throw new RawWriteGateError(`${where}.count must be a positive integer`);
  if (typeof reason !== 'string' || reason.trim().length === 0) {
    throw new RawWriteGateError(`${where}.reason must say why the write may stay raw`);
  }
  return { call, category, count, file, reason };
}

export function parseRawWriteAllowList(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new RawWriteGateError(`is not valid JSON (${causeOf(error)})`);
  }
  if (!isPlainObject(parsed) || !hasExactKeys(parsed, [...RAW_WRITE_CATEGORIES].sort())) {
    throw new RawWriteGateError(`must hold exactly the lists ${RAW_WRITE_CATEGORIES.join(' and ')}`);
  }
  const entries = [];
  const seen = new Set();
  for (const category of RAW_WRITE_CATEGORIES) {
    if (!Array.isArray(parsed[category])) throw new RawWriteGateError(`${category} must be a list`);
    for (const [index, raw] of parsed[category].entries()) {
      const entry = parseEntry(raw, category, index);
      const key = `${entry.file}\0${entry.call}`;
      if (seen.has(key)) throw new RawWriteGateError(`lists ${entry.call} in ${entry.file} twice`);
      seen.add(key);
      entries.push(entry);
    }
  }
  return entries;
}
