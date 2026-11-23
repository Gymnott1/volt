/**
 * Manifest of the optional realistic asset set, written by `npm run assets`
 * (apps/client/public/assets/optimized/manifest.json) and read by the client loader. Shared so both
 * sides agree on the format; the client validates it like any other untrusted input.
 */
import { z } from 'zod';

/** Licenses the project accepts (CREDITS.md). Everything else is rejected by the pipeline. */
export const ASSET_LICENSES = ['CC0', 'CC-BY-3.0', 'CC-BY-4.0', 'Mixamo'] as const;
export type AssetLicense = (typeof ASSET_LICENSES)[number];

export const VEHICLE_ROLES = ['sedan', 'hatchback', 'taxi', 'van', 'pickup'] as const;
export const PROP_ROLES = [
  'crate',
  'crateLarge',
  'barrel',
  'dumpster',
  'lamp',
  'trafficLight',
  'sign',
  'barrier',
  'cone',
  'tree',
  'treeSmall',
  'planter',
  'hydrant',
  'trash',
] as const;

/**
 * Canonical animation clip names inside each optimised character file (from the file names in
 * raw/animations/, see docs/ASSET_SHORTLIST.md).
 */
export const CHARACTER_CLIPS = [
  'idle',
  'run',
  'walk',
  'run-back',
  'strafe-left',
  'strafe-right',
  'roll',
  'punch-1',
  'punch-2',
  'punch-3',
  'bat-swing',
  'knife-slash',
  'pistol-idle',
  'pistol-shoot',
  'shotgun-shoot',
  'hit',
  'death',
  'pickup',
] as const;
export type CharacterClip = (typeof CHARACTER_CLIPS)[number];

const relPath = z
  .string()
  .max(200)
  .regex(/^[a-z0-9][a-z0-9/_.-]*\.glb$/)
  .refine((p) => !p.includes('..'), 'no parent paths');

export const AssetLodSchema = z.object({
  /** Path under assets/optimized/. */
  file: relPath,
  triangles: z.number().int().nonnegative(),
  /** Estimated GPU texture memory in bytes. */
  textureBytes: z.number().int().nonnegative(),
  /** File size in bytes. */
  bytes: z.number().int().nonnegative(),
  /** Largest texture edge in this LOD (px). */
  maxTexture: z.number().int().nonnegative(),
});

export const AssetCreditSchema = z.object({
  title: z.string().max(200),
  author: z.string().max(200),
  license: z.enum(ASSET_LICENSES),
  url: z
    .string()
    .max(500)
    .regex(/^https:\/\//),
});

export const ManifestAssetSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/),
  kind: z.enum(['vehicle', 'character', 'prop']),
  /** Vehicles: VEHICLE_ROLES; props: PROP_ROLES; characters: free id. */
  role: z.string().max(48),
  /** Fictional display name (no real brands). */
  name: z.string().max(80),
  /** LOD 0 (full), 1 (~50 %), 2 (~15 %). */
  lods: z.array(AssetLodSchema).min(1).max(3),
  /** Size in meters after normalisation (x = width, y = height, z = length / depth). */
  size: z.tuple([z.number(), z.number(), z.number()]),
  /** Characters: animation clips present in the file. */
  clips: z.array(z.enum(CHARACTER_CLIPS)).default([]),
  credit: AssetCreditSchema,
});
export type ManifestAsset = z.infer<typeof ManifestAssetSchema>;

export const AssetManifestSchema = z.object({
  version: z.literal(1),
  generated: z.string().max(40),
  /** Texture container used: KTX2 needs the Basis transcoder in optimized/basis/. */
  textures: z.enum(['ktx2', 'webp', 'original']),
  assets: z.array(ManifestAssetSchema).max(200),
});
export type AssetManifest = z.infer<typeof AssetManifestSchema>;
