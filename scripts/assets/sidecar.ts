/**
 * Asset sidecars (`<id>.json` next to each raw asset): fictional name, role and license / credit.
 * Enforces the license policy in CREDITS.md and keeps real car brands out.
 */
import { existsSync, readFileSync } from 'node:fs';
import { ASSET_LICENSES, PROP_ROLES, VEHICLE_ROLES } from '@street-arena/shared';
import { z } from 'zod';

export type RawKind = 'vehicles' | 'characters' | 'props';

const SidecarSchema = z
  .object({
    name: z.string().min(1).max(80),
    role: z.string().min(1).max(48),
    license: z.string().min(1).max(40),
    title: z.string().min(1).max(200),
    author: z.string().min(1).max(200),
    url: z.string().max(500).regex(/^https:\/\//, 'must be an https:// link'),
    hero: z.boolean().default(false),
    /**
     * Credit title shown in the game (CC-BY 4.0 doesn't require the original title). Must not name
     * a real brand. Defaults to `title`.
     */
    creditTitle: z.string().min(1).max(200).optional(),
    /**
     * "I checked this model: no logos, badges or brand names are visible" — needed when the
     * original title names a real brand (the model may still be used under CREDITS.md's policy).
     */
    brandFree: z.boolean().default(false),
    /**
     * Simplify the full-detail level to about this many triangles first (e.g. raw 3D scans with
     * millions of triangles). LOD 1 / 2 are then 50 % / 15 % of that.
     */
    targetTriangles: z.number().int().min(500).max(200_000).optional(),
    /** Max texture edge (px) for this asset, if lower than its kind's default (many textures). */
    textureMax: z.number().int().min(128).max(2048).optional(),
    forward: z.enum(['+z', '-z', '+x', '-x']).optional(),
    scale: z.number().positive().max(1000).optional(),
  })
  .strict();
export type Sidecar = z.infer<typeof SidecarSchema> & { license: (typeof ASSET_LICENSES)[number] };

/** Licenses that are never allowed, with the reason (matched loosely against the sidecar value). */
const FORBIDDEN: [RegExp, string][] = [
  [/\bnc\b|non-?commercial/i, 'non-commercial licenses (CC-BY-NC) are not allowed'],
  [/\bnd\b|no-?deriv/i, 'no-derivatives licenses (CC-BY-ND) are not allowed — we convert every model'],
  [/editorial/i, '"editorial use only" is not allowed'],
  [/rip|extract|unknown|unclear|standard|store|royalty/i, 'ripped, store or unclear licenses are not allowed'],
];

/**
 * Real vehicle brands / makers. Matched as whole words in names so ordinary part names ("seat",
 * "mini", "ram") never trigger.
 */
const BRANDS = [
  'acura', 'alfa romeo', 'aston martin', 'audi', 'bentley', 'bmw', 'bugatti', 'buick', 'cadillac',
  'chevrolet', 'chevy', 'chrysler', 'citroen', 'dacia', 'daewoo', 'datsun', 'dodge', 'ferrari', 'fiat',
  'ford', 'gmc', 'holden', 'honda', 'hummer', 'hyundai', 'infiniti', 'isuzu', 'jaguar', 'jeep', 'kia',
  'lada', 'lamborghini', 'lancia', 'land rover', 'lexus', 'lincoln', 'lotus', 'maserati', 'maybach',
  'mazda', 'mclaren', 'mercedes', 'mitsubishi', 'nissan', 'opel', 'peugeot', 'plymouth', 'pontiac',
  'porsche', 'renault', 'rolls-royce', 'rolls royce', 'saab', 'skoda', 'subaru', 'suzuki', 'tesla',
  'toyota', 'vauxhall', 'volkswagen', 'volvo', 'corolla', 'civic', 'mustang', 'camaro', 'golf',
  'beetle', 'prius', 'hilux', 'transit', 'sprinter', 'f-150', 'f150', 'impala', 'crown victoria',
];
const BRAND_RE = new RegExp(`\\b(${BRANDS.map((b) => b.replace(/[-\s]/g, '[-\\s_]?')).join('|')})\\b`, 'i');

/** First real brand found in `text`, or null. */
export function findBrand(text: string): string | null {
  const m = BRAND_RE.exec(text.replace(/[_.]/g, ' '));
  return m ? (m[1] ?? m[0]) : null;
}

/** Normalises a written license ("CC BY 4.0", "cc-by-4.0", "Public Domain") to an allowed id, or explains why not. */
export function checkLicense(raw: string): { ok: true; license: Sidecar['license'] } | { ok: false; error: string } {
  for (const [re, why] of FORBIDDEN) if (re.test(raw)) return { ok: false, error: why };
  const s = raw.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (s === 'cc0' || s === 'cc0-1.0' || s === 'public-domain' || s === 'cc0-public-domain')
    return { ok: true, license: 'CC0' };
  if (s === 'mixamo') return { ok: true, license: 'Mixamo' };
  if (/^cc-?by-?3(\.0)?$/.test(s)) return { ok: true, license: 'CC-BY-3.0' };
  if (/^cc-?by-?4(\.0)?$/.test(s) || s === 'cc-by' || s === 'cc-attribution') return { ok: true, license: 'CC-BY-4.0' };
  if (/sa|share-?alike/.test(s)) return { ok: false, error: 'ShareAlike licenses are not on the allowed list' };
  return { ok: false, error: `unknown license "${raw}" (allowed: ${ASSET_LICENSES.join(', ')})` };
}

/** Reads and validates `<id>.json`. Returns the sidecar or a list of errors. */
export function readSidecar(
  path: string,
  kind: RawKind,
  label = path,
): { sidecar: Sidecar } | { errors: string[] } {
  if (!existsSync(path)) return { errors: [`missing sidecar ${label} (see docs/ASSET_SHORTLIST.md)`] };
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    return { errors: [`${label}: not valid JSON (${err instanceof Error ? err.message : String(err)})`] };
  }
  const parsed = SidecarSchema.safeParse(json);
  if (!parsed.success) return { errors: parsed.error.issues.map((i) => `${label}: ${i.path.join('.')}: ${i.message}`) };
  const s = parsed.data;
  const errors: string[] = [];
  const lic = checkLicense(s.license);
  if (!lic.ok) errors.push(`${label}: ${lic.error}`);
  if (kind === 'vehicles' && !(VEHICLE_ROLES as readonly string[]).includes(s.role))
    errors.push(`${label}: role must be one of ${VEHICLE_ROLES.join(', ')}`);
  if (kind === 'props' && !(PROP_ROLES as readonly string[]).includes(s.role))
    errors.push(`${label}: role must be one of ${PROP_ROLES.join(', ')}`);
  const brand = findBrand(s.name);
  if (brand) errors.push(`${label}: name "${s.name}" uses a real brand (${brand}) — pick a fictional name`);
  const titleBrand = findBrand(s.title);
  if (titleBrand && !s.brandFree)
    errors.push(
      `${label}: the model is titled after a real brand (${titleBrand}). Use an unbranded model, or check that ` +
        'no logo / badge / brand name is visible, then set "brandFree": true and a brand-free "creditTitle"',
    );
  const shown = s.creditTitle ?? s.title;
  const shownBrand = findBrand(shown);
  if (shownBrand)
    errors.push(`${label}: the credit shown in the game would name a real brand (${shownBrand}) — set "creditTitle"`);

  if (errors.length > 0 || !lic.ok) return { errors };
  return { sidecar: { ...s, license: lic.license } };
}
