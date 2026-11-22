/**
 * Age gate: minimum age per country (ISO 3166-1 alpha-2). The game is for 15+ worldwide and
 * 18+ in Kenya. Enforced by the server on guest sign-up; the client only collects the answer.
 */
export const DEFAULT_MIN_AGE = 15;
export const MIN_AGE_BY_COUNTRY: Readonly<Record<string, number>> = { KE: 18 };

export const COUNTRY_CODE = /^[A-Z]{2}$/;
export const BIRTH_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function minAgeFor(country: string): number {
  return MIN_AGE_BY_COUNTRY[country.toUpperCase()] ?? DEFAULT_MIN_AGE;
}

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

/** Checks a declared birth date against the strictest of the given countries' rules. */
export function checkAge(birthDate: string, countries: string[], today?: Date): AgeCheck {
  const minAge = Math.max(DEFAULT_MIN_AGE, ...countries.filter((c) => COUNTRY_CODE.test(c)).map(minAgeFor));
  const age = ageOn(birthDate, today);
  if (age === null) return { ok: false, reason: 'invalid', minAge };
  if (age < minAge) return { ok: false, reason: 'too_young', minAge };
  return { ok: true, age };
}
