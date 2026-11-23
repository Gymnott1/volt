/**
 * UI themes: colour tokens (CSS variables) + generated SVG art (coin emblem, menu artwork,
 * background pattern) per theme. Gold is the default. Purely visual, saved locally.
 *
 * The crypto themes use the currencies' colours and currency signs (₿ Ξ ₮ ◎) drawn as simple
 * shapes — never the official logos, which are trademarks.
 */

export const THEMES = ['gold', 'bitcoin', 'ethereum', 'tether', 'solana', 'volt'] as const;
export type ThemeId = (typeof THEMES)[number];
export const DEFAULT_THEME: ThemeId = 'gold';

type Glyph = 'au' | 'btc' | 'eth' | 'usdt' | 'sol' | 'volt';
type Pattern = 'ingots' | 'chain' | 'hex' | 'ledger' | 'waves' | 'circuit';

interface ThemeDef {
  label: string;
  tagline: string;
  glyph: Glyph;
  pattern: Pattern;
  /** Coin metal: highlight, body, rim shadow, glyph ink. Two bodies = linear gradient. */
  coin: { hi: string; mid: string; lo: string; ink: string; mid2?: string };
  vars: {
    bg: string;
    bgHi: string;
    panelRgb: string;
    panelSolid: string;
    shadeRgb: string;
    line: string;
    text: string;
    muted: string;
    accent: string;
    accentHi: string;
    accentLo: string;
    accent2: string;
    onAccent: string;
  };
}

export const THEME_DEFS: Record<ThemeId, ThemeDef> = {
  gold: {
    label: 'Gold',
    tagline: 'Bullion and brass',
    glyph: 'au',
    pattern: 'ingots',
    coin: { hi: '#fff2b8', mid: '#e8b23a', lo: '#8a5a0c', ink: '#5a3a06' },
    vars: {
      bg: '#15120c',
      bgHi: '#2a2215',
      panelRgb: '28, 23, 14',
      panelSolid: '#221c12',
      shadeRgb: '14, 11, 6',
      line: 'rgba(255, 214, 140, 0.12)',
      text: '#f6f1e6',
      muted: '#b3a88f',
      accent: '#f5c451',
      accentHi: '#ffe08a',
      accentLo: '#c8901c',
      accent2: '#ff8a3d',
      onAccent: '#1d1503',
    },
  },
  bitcoin: {
    label: 'Bitcoin',
    tagline: 'Orange blocks, hard money',
    glyph: 'btc',
    pattern: 'chain',
    coin: { hi: '#ffd59a', mid: '#f7931a', lo: '#9a4f00', ink: '#fff6e8' },
    vars: {
      bg: '#14110e',
      bgHi: '#2b1f12',
      panelRgb: '27, 21, 15',
      panelSolid: '#231a11',
      shadeRgb: '13, 10, 7',
      line: 'rgba(247, 147, 26, 0.16)',
      text: '#f7f1ea',
      muted: '#b8a690',
      accent: '#f7931a',
      accentHi: '#ffb54d',
      accentLo: '#c86a00',
      accent2: '#ffd166',
      onAccent: '#1d0f00',
    },
  },
  ethereum: {
    label: 'Ethereum',
    tagline: 'Violet crystal lattice',
    glyph: 'eth',
    pattern: 'hex',
    coin: { hi: '#e3e8ff', mid: '#7b8ff0', lo: '#2f3a8c', ink: '#ffffff' },
    vars: {
      bg: '#0f111c',
      bgHi: '#1d2240',
      panelRgb: '19, 22, 38',
      panelSolid: '#181c30',
      shadeRgb: '8, 9, 18',
      line: 'rgba(160, 175, 255, 0.14)',
      text: '#eef0ff',
      muted: '#a2a8cc',
      accent: '#8c9cff',
      accentHi: '#b8c2ff',
      accentLo: '#5b6de0',
      accent2: '#c38bff',
      onAccent: '#0b0e2a',
    },
  },
  tether: {
    label: 'Tether',
    tagline: 'Steady green ledger',
    glyph: 'usdt',
    pattern: 'ledger',
    coin: { hi: '#c8f5e3', mid: '#26a17b', lo: '#0c5a42', ink: '#ffffff' },
    vars: {
      bg: '#0e1412',
      bgHi: '#16302a',
      panelRgb: '16, 26, 23',
      panelSolid: '#13221d',
      shadeRgb: '7, 12, 10',
      line: 'rgba(80, 227, 181, 0.13)',
      text: '#eef8f4',
      muted: '#98b5aa',
      accent: '#2ec08f',
      accentHi: '#6cf0c2',
      accentLo: '#1a8a66',
      accent2: '#9be7ff',
      onAccent: '#03160f',
    },
  },
  solana: {
    label: 'Solana',
    tagline: 'Purple to mint, fast',
    glyph: 'sol',
    pattern: 'waves',
    coin: { hi: '#f1e6ff', mid: '#9945ff', mid2: '#14f195', lo: '#3b1a73', ink: '#ffffff' },
    vars: {
      bg: '#110e1b',
      bgHi: '#24183f',
      panelRgb: '23, 18, 38',
      panelSolid: '#1c1630',
      shadeRgb: '9, 7, 16',
      line: 'rgba(170, 120, 255, 0.15)',
      text: '#f3efff',
      muted: '#aaa0c8',
      accent: '#14f195',
      accentHi: '#7dffc6',
      accentLo: '#0bb36d',
      accent2: '#b06bff',
      onAccent: '#04170e',
    },
  },
  volt: {
    label: 'Volt (classic)',
    tagline: 'The original neon',
    glyph: 'volt',
    pattern: 'circuit',
    coin: { hi: '#d9fbff', mid: '#2fe4ff', lo: '#0b6f86', ink: '#05202a' },
    vars: {
      bg: '#14161c',
      bgHi: '#232733',
      panelRgb: '20, 22, 28',
      panelSolid: '#1c1f27',
      shadeRgb: '10, 12, 16',
      line: 'rgba(255, 255, 255, 0.1)',
      text: '#f2f3f5',
      muted: '#9aa3b2',
      accent: '#2fe4ff',
      accentHi: '#7af1ff',
      accentLo: '#12a8e0',
      accent2: '#ff3fd0',
      onAccent: '#03141c',
    },
  },
};

/** "#rrggbb" → "r, g, b" for rgba(var(--x-rgb), a). */
export function hexToRgb(hex: string): string {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

function glyphSvg(g: Glyph, ink: string): string {
  switch (g) {
    case 'au':
      return `<text x="60" y="75" text-anchor="middle" font-family="Georgia,'Times New Roman',serif" font-size="40" font-weight="700" fill="${ink}">Au</text>`;
    case 'btc': // ₿: a B with two short strokes through the top and bottom
      return (
        `<text x="61" y="79" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="52" font-weight="700" fill="${ink}">B</text>` +
        `<rect x="51" y="27" width="5" height="12" rx="1" fill="${ink}"/><rect x="62" y="27" width="5" height="12" rx="1" fill="${ink}"/>` +
        `<rect x="51" y="81" width="5" height="12" rx="1" fill="${ink}"/><rect x="62" y="81" width="5" height="12" rx="1" fill="${ink}"/>`
      );
    case 'eth': // Ξ
      return `<g fill="${ink}"><rect x="38" y="38" width="44" height="8" rx="2"/><rect x="43" y="56" width="34" height="8" rx="2"/><rect x="38" y="74" width="44" height="8" rx="2"/></g>`;
    case 'usdt': // ₮: a T with two slanted strokes across the stem
      return (
        `<g fill="${ink}"><rect x="36" y="34" width="48" height="10" rx="2"/><rect x="55" y="34" width="10" height="54" rx="2"/>` +
        `<rect x="46" y="56" width="28" height="6" rx="2" transform="rotate(-18 60 59)"/><rect x="46" y="68" width="28" height="6" rx="2" transform="rotate(-18 60 71)"/></g>`
      );
    case 'sol': // ◎
      return `<circle cx="60" cy="60" r="21" fill="none" stroke="${ink}" stroke-width="7"/><circle cx="60" cy="60" r="8" fill="${ink}"/>`;
    case 'volt':
      return `<path d="M66 28 L42 64 H58 L52 92 L78 54 H62 Z" fill="${ink}"/>`;
  }
}

/** Coin medallion (120 × 120): metal body, reeded edge, inner ring, shine, currency sign. */
export function coinSvg(id: ThemeId): string {
  const { coin, glyph } = THEME_DEFS[id];
  const body = coin.mid2
    ? `<linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${coin.mid}"/><stop offset="1" stop-color="${coin.mid2}"/></linearGradient>`
    : `<radialGradient id="b" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="${coin.hi}"/><stop offset="0.5" stop-color="${coin.mid}"/><stop offset="1" stop-color="${coin.lo}"/></radialGradient>`;
  let ticks = '';
  for (let i = 0; i < 60; i += 1) {
    const a = (i / 60) * Math.PI * 2;
    const x1 = (60 + Math.cos(a) * 50).toFixed(1);
    const y1 = (60 + Math.sin(a) * 50).toFixed(1);
    const x2 = (60 + Math.cos(a) * 55).toFixed(1);
    const y2 = (60 + Math.sin(a) * 55).toFixed(1);
    ticks += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs>${body}</defs>` +
    `<circle cx="60" cy="61.5" r="57" fill="#000" fill-opacity="0.35"/>` +
    `<circle cx="60" cy="60" r="57" fill="url(#b)"/>` +
    `<g stroke="${coin.lo}" stroke-opacity="0.55" stroke-width="1.6">${ticks}</g>` +
    `<circle cx="60" cy="60" r="57" fill="none" stroke="${coin.lo}" stroke-width="2"/>` +
    `<circle cx="60" cy="60" r="45" fill="none" stroke="${coin.hi}" stroke-opacity="0.75" stroke-width="2"/>` +
    `<circle cx="60" cy="60" r="42" fill="none" stroke="${coin.lo}" stroke-opacity="0.45" stroke-width="1.5"/>` +
    glyphSvg(glyph, coin.ink) +
    `<path d="M22 46 A40 40 0 0 1 62 18" fill="none" stroke="#fff" stroke-opacity="0.4" stroke-width="4" stroke-linecap="round"/>` +
    `</svg>`
  );
}

/** Large decorative artwork for the menu card: rings, rays and the coin, fading out. */
function artSvg(id: ThemeId): string {
  const t = THEME_DEFS[id].vars;
  let rays = '';
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    rays += `<line x1="${(200 + Math.cos(a) * 92).toFixed(1)}" y1="${(200 + Math.sin(a) * 92).toFixed(1)}" x2="${(200 + Math.cos(a) * (i % 2 ? 150 : 190)).toFixed(1)}" y2="${(200 + Math.sin(a) * (i % 2 ? 150 : 190)).toFixed(1)}"/>`;
  }
  const coin = encodeURIComponent(coinSvg(id));
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 400 400">` +
    `<defs><radialGradient id="glow"><stop offset="0" stop-color="${t.accent}" stop-opacity="0.35"/><stop offset="1" stop-color="${t.accent}" stop-opacity="0"/></radialGradient></defs>` +
    `<circle cx="200" cy="200" r="200" fill="url(#glow)"/>` +
    `<g stroke="${t.accent}" stroke-opacity="0.22" stroke-width="2" stroke-linecap="round">${rays}</g>` +
    `<circle cx="200" cy="200" r="120" fill="none" stroke="${t.accent}" stroke-opacity="0.25" stroke-width="1.5" stroke-dasharray="4 8"/>` +
    `<circle cx="200" cy="200" r="160" fill="none" stroke="${t.accent2}" stroke-opacity="0.16" stroke-width="1"/>` +
    `<image x="120" y="120" width="160" height="160" href="data:image/svg+xml,${coin}" xlink:href="data:image/svg+xml,${coin}" opacity="0.9"/>` +
    `</svg>`
  );
}

/** Seamless background tile (64 × 64) in the accent colour, very faint. */
function patternSvg(id: ThemeId): string {
  const c = THEME_DEFS[id].vars.accent;
  const open = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><g fill="none" stroke="${c}" stroke-opacity="0.07" stroke-width="1.2">`;
  const close = `</g></svg>`;
  switch (THEME_DEFS[id].pattern) {
    case 'ingots':
      return `${open}<rect x="2" y="6" width="28" height="12" rx="3"/><rect x="34" y="6" width="28" height="12" rx="3"/><rect x="-14" y="38" width="28" height="12" rx="3"/><rect x="18" y="38" width="28" height="12" rx="3"/><rect x="50" y="38" width="28" height="12" rx="3"/>${close}`;
    case 'chain':
      return `${open}<rect x="6" y="6" width="16" height="16" rx="2"/><rect x="42" y="42" width="16" height="16" rx="2"/><path d="M22 14 H50 V42 M14 22 V50 H42"/>${close}`;
    case 'hex':
      return `${open}<path d="M16 2 L30 10 V26 L16 34 L2 26 V10 Z M48 34 L62 42 V58 L48 66 L34 58 V42 Z M48 -30 L62 -22 V-6 L48 2"/>${close}`;
    case 'ledger':
      return `${open}<path d="M0 16 H64 M0 48 H64"/><circle cx="16" cy="16" r="2"/><circle cx="48" cy="48" r="2"/>${close}`;
    case 'waves':
      return `${open}<path d="M0 20 C16 8 32 32 48 20 S64 8 64 8 M0 52 C16 40 32 64 48 52 S64 40 64 40"/>${close}`;
    case 'circuit':
      return `${open}<path d="M0 32 H20 L28 24 H64 M32 0 V12 L40 20 V64"/><circle cx="20" cy="32" r="2"/><circle cx="40" cy="20" r="2"/>${close}`;
  }
}

const url = (svg: string): string => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

/** Applies a theme to the whole page (CSS variables, art, browser theme colour). */
export function applyTheme(id: ThemeId): void {
  const t = THEME_DEFS[id];
  const v = t.vars;
  const root = document.documentElement;
  const set = (k: string, val: string): void => root.style.setProperty(k, val);
  set('--bg', v.bg);
  set('--bg-hi', v.bgHi);
  set('--panel', `rgba(${v.panelRgb}, 0.84)`);
  set('--panel-rgb', v.panelRgb);
  set('--panel-solid', v.panelSolid);
  set('--shade-rgb', v.shadeRgb);
  set('--line', v.line);
  set('--text', v.text);
  set('--muted', v.muted);
  set('--accent', v.accent);
  set('--accent-rgb', hexToRgb(v.accent));
  set('--accent-hi', v.accentHi);
  set('--accent-lo', v.accentLo);
  set('--accent-2', v.accent2);
  set('--accent-2-rgb', hexToRgb(v.accent2));
  set('--on-accent', v.onAccent);
  set('--theme-emblem', url(coinSvg(id)));
  set('--theme-art', url(artSvg(id)));
  set('--theme-pattern', url(patternSvg(id)));
  root.dataset.theme = id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', v.bg);
}

const KEY = 'volt-district.theme';

export function loadTheme(): ThemeId {
  try {
    const v = localStorage.getItem(KEY);
    return THEMES.find((t) => t === v) ?? DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function saveTheme(id: ThemeId): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // storage unavailable — the theme still applies this session
  }
}
