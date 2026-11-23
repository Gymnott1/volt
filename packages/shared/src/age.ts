/**
 * Age gate: one international rating — players must be MIN_AGE or older, everywhere.
 * Enforced by the server on guest sign-up; the client only collects the answer and no birth date
 * is ever stored (the session token only carries an "age verified" flag).
 */
export const MIN_AGE = 15;

export const BIRTH_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Whole years between a birth date (YYYY-MM-DD) and `today`; null for invalid / future dates. */
export function ageOn(birthDate: string, today: Date = new Date()): number | null {
  if (!BIRTH_DATE.test(birthDate)) return null;
  const [y, m, d] = birthDate.split('-').map(Number) as [number, number, number];
  const born = new Date(Date.UTC(y, m - 1, d));
  if (born.getUTCFullYear() !== y || born.getUTCMonth() !== m - 1 || born.getUTCDate() !== d) return null;
  if (born.getTime() > today.getTime() || y < 1900) return null;
  let age = today.getUTCFullYear() - y;
  const beforeBirthday =
    today.getUTCMonth() < m - 1 || (today.getUTCMonth() === m - 1 && today.getUTCDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}

export type AgeCheck =
  { ok: true; age: number } | { ok: false; reason: 'invalid' | 'too_young'; minAge: number };

/** Checks a declared birth date against the international minimum age. */
export function checkAge(birthDate: string, today?: Date): AgeCheck {
  const age = ageOn(birthDate, today);
  if (age === null) return { ok: false, reason: 'invalid', minAge: MIN_AGE };
  if (age < MIN_AGE) return { ok: false, reason: 'too_young', minAge: MIN_AGE };
  return { ok: true, age };
}
