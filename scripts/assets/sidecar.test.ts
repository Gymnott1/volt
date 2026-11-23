import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkLicense, findBrand, readSidecar } from './sidecar';

describe('license policy', () => {
  it('accepts CC0, CC-BY and Mixamo in their usual spellings', () => {
    expect(checkLicense('CC0')).toEqual({ ok: true, license: 'CC0' });
    expect(checkLicense('CC0 Public Domain')).toEqual({ ok: true, license: 'CC0' });
    expect(checkLicense('CC BY 4.0')).toEqual({ ok: true, license: 'CC-BY-4.0' });
    expect(checkLicense('cc-by-3.0')).toEqual({ ok: true, license: 'CC-BY-3.0' });
    expect(checkLicense('Mixamo')).toEqual({ ok: true, license: 'Mixamo' });
  });

  it('rejects NC, ND, editorial, ShareAlike, store and unknown licenses', () => {
    for (const l of ['CC-BY-NC-4.0', 'CC BY-ND 4.0', 'Editorial use only', 'CC-BY-SA-4.0', 'Standard', 'unknown', 'GPL']) {
      expect(checkLicense(l).ok, l).toBe(false);
    }
  });
});

describe('brand check', () => {
  it('finds real brands as whole words, not inside part names', () => {
    expect(findBrand('Toyota Corolla 2020')).toBe('Toyota');
    expect(findBrand('mercedes_badge_front')).toBe('mercedes');
    expect(findBrand('Land-Rover Defender')).not.toBeNull();
    expect(findBrand('seat_driver')).toBeNull();
    expect(findBrand('mini_mirror')).toBeNull();
    expect(findBrand('Corsa Line Sedan')).toBeNull();
  });
});

describe('sidecars', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sidecar-test-'));
  const write = (name: string, body: unknown): string => {
    const p = join(dir, name);
    writeFileSync(p, JSON.stringify(body));
    return p;
  };
  const base = {
    name: 'Metro Cab',
    role: 'taxi',
    license: 'CC-BY-4.0',
    title: 'City taxi',
    author: 'someone',
    url: 'https://sketchfab.com/3d-models/x',
  };

  it('reads a valid vehicle sidecar', () => {
    const r = readSidecar(write('ok.json', base), 'vehicles');
    expect('sidecar' in r && r.sidecar.license).toBe('CC-BY-4.0');
  });

  it('rejects branded names, bad roles, non-https links and forbidden licenses', () => {
    const errs = (body: unknown): string[] => {
      const r = readSidecar(write('x.json', body), 'vehicles');
      return 'errors' in r ? r.errors : [];
    };
    expect(errs({ ...base, name: 'Ford Taxi' }).join()).toMatch(/real brand/);
    expect(errs({ ...base, role: 'tank' }).join()).toMatch(/role/);
    expect(errs({ ...base, url: 'http://x.com' }).join()).toMatch(/https/);
    expect(errs({ ...base, license: 'CC-BY-NC-4.0' }).join()).toMatch(/non-commercial/);
    expect(readSidecar(join(dir, 'missing.json'), 'vehicles')).toHaveProperty('errors');
  });

  it('allows a real car only with the "no logos" sign-off and a brand-free credit title', () => {
    const real = { ...base, name: 'Rustline Saloon', title: 'Abandoned Car - BMW E30 Sedan' };
    expect(readSidecar(write('a.json', real), 'vehicles')).toHaveProperty('errors');
    expect(readSidecar(write('b.json', { ...real, brandFree: true }), 'vehicles')).toHaveProperty('errors');
    const ok = readSidecar(write('c.json', { ...real, brandFree: true, creditTitle: 'Abandoned Car (sedan)' }), 'vehicles');
    expect(ok).toHaveProperty('sidecar');
  });
});
