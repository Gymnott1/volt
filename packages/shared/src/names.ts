/** Display-name rules (spec §6: 3–16 chars, [A-Za-z0-9_ ], basic profanity filter). */
import { NAME_MAX, NAME_MIN, NAME_PATTERN } from './constants.js';

/**
 * Basic blocklist. Matching is done on a normalized form (lowercase, digits mapped to look-alike
 * letters, separators removed) so trivial obfuscation like "n_a z1" is still caught.
 */
const BLOCKED_FRAGMENTS: readonly string[] = [
  'fuck',
  'shit',
  'cunt',
  'bitch',
  'nigg',
  'fag',
  'retard',
  'whore',
  'slut',
  'rape',
  'nazi',
  'hitler',
  'kike',
  'spic',
  'chink',
  'tranny',
  'cock',
  'dick',
  'pussy',
  'penis',
  'vagina',
  'porn',
];

const LEET: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
  '9': 'g',
};

function normalizeForFilter(name: string): string {
  return name
    .toLowerCase()
    .replace(/[0-9]/g, (d) => LEET[d] ?? d)
    .replace(/[^a-z]/g, '');
}

export function containsProfanity(name: string): boolean {
  const n = normalizeForFilter(name);
  return BLOCKED_FRAGMENTS.some((f) => n.includes(f));
}

/** Trims and collapses inner whitespace. */
export function normalizeName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export type NameError = 'too_short' | 'too_long' | 'invalid_chars' | 'profanity';

export function validateName(raw: string): { ok: true; name: string } | { ok: false; error: NameError } {
  const name = normalizeName(raw);
  if (name.length < NAME_MIN) return { ok: false, error: 'too_short' };
  if (name.length > NAME_MAX) return { ok: false, error: 'too_long' };
  if (!NAME_PATTERN.test(name)) return { ok: false, error: 'invalid_chars' };
  if (containsProfanity(name)) return { ok: false, error: 'profanity' };
  return { ok: true, name };
}
