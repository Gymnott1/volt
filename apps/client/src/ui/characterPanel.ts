/**
 * Character picker: model (portraits rendered from the real models), skin tone, hair, top and
 * bottom colours, and the accent colour of your ground ring — with a large live preview. Saved
 * locally and sent with sign-in; the server validates it (zod) and shares it with everyone.
 */
import {
  ACCENT_COLORS,
  HAIR_COLORS,
  OUTFIT_COLORS,
  SKIN_TONES,
  HELMETS,
  isValidGear,
  isValidPaint,
  packPaint,
  unpackPaint,
  type Paint,
} from '@street-arena/shared';
import { byId, clear, el, show } from './dom';

export interface Look {
  skin: number;
  accent: number;
  /** Packed appearance (shared look.ts); 0 = the model's own colours. */
  paint: number;
  /** Helmet: 0 = the model's default, 1 = none, 2.. = HELMETS. */
  gear: number;
}

const KEY = 'volt-district.look';

export function loadLook(count: number): Look {
  try {
    const raw = localStorage.getItem(KEY);
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o.skin === 'number' && typeof o.accent === 'number') {
        return {
          skin: Math.max(0, Math.floor(o.skin)) % Math.max(1, count),
          accent: Math.max(0, Math.floor(o.accent)) % ACCENT_COLORS.length,
          paint: typeof o.paint === 'number' && isValidPaint(o.paint) ? o.paint : 0,
          gear: typeof o.gear === 'number' && isValidGear(o.gear) ? o.gear : 0,
        };
      }
    }
  } catch {
    // fall through to a random look
  }
  return {
    skin: Math.floor(Math.random() * Math.max(1, count)),
    accent: Math.floor(Math.random() * ACCENT_COLORS.length),
    paint: 0,
    gear: 0,
  };
}

function saveLook(look: Look): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(look));
  } catch {
    // storage unavailable — the look still applies this session
  }
}

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** Copies a portrait into a new canvas (a canvas element can only live in one place). */
function copyOf(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.getContext('2d')?.drawImage(src, 0, 0);
  return c;
}

type Slot = keyof Paint;
const ROWS: { slot: Slot; id: string; palette: readonly number[]; name: string }[] = [
  { slot: 'tone', id: 'tone-row', palette: SKIN_TONES, name: 'Skin tone' },
  { slot: 'hair', id: 'hair-row', palette: HAIR_COLORS, name: 'Hair' },
  { slot: 'top', id: 'top-row', palette: OUTFIT_COLORS, name: 'Top' },
  { slot: 'bottom', id: 'bottom-row', palette: OUTFIT_COLORS, name: 'Bottom' },
];

export class CharacterPanel {
  private readonly root = byId<HTMLDivElement>('character-panel');
  private readonly grid = byId<HTMLDivElement>('character-grid');
  private readonly swatches = byId<HTMLDivElement>('accent-row');
  private readonly portrait = byId<HTMLButtonElement>('menu-character');
  private readonly previewBox = byId<HTMLDivElement>('character-preview-canvas');
  private current: Look;
  private previewTimer = 0;
  onClose: () => void = () => {};

  /**
   * `thumbs`: one portrait per model. `preview`: renders a full look (model + colours) as a
   * canvas — used for the live preview and the menu portrait.
   */
  constructor(
    private readonly thumbs: HTMLCanvasElement[],
    private readonly preview: (look: Look) => HTMLCanvasElement,
  ) {
    this.current = loadLook(thumbs.length);
    byId<HTMLButtonElement>('character-close').addEventListener('click', () => this.close());
    byId<HTMLButtonElement>('character-reset').addEventListener('click', () =>
      this.set({ ...this.current, paint: 0 }),
    );
    this.portrait.addEventListener('click', () => this.open());
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
    this.render();
  }

  get look(): Look {
    return this.current;
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(): void {
    this.render();
    show(this.root, true);
  }

  close(): void {
    if (!this.isOpen) return;
    show(this.root, false);
    this.onClose();
  }

  private set(look: Look): void {
    this.current = look;
    saveLook(look);
    this.render();
  }

  private swatch(
    label: string,
    color: number | null,
    selected: boolean,
    onPick: () => void,
  ): HTMLButtonElement {
    const s = el('button', {
      class: `accent-swatch${selected ? ' selected' : ''}${color === null ? ' own' : ''}`,
      attrs: {
        type: 'button',
        role: 'radio',
        'aria-checked': String(selected),
        'aria-label': label,
        title: label,
      },
    });
    if (color !== null) s.style.background = hex(color);
    s.addEventListener('click', onPick);
    return s;
  }

  private render(): void {
    const accent = hex(ACCENT_COLORS[this.current.accent] ?? 0xffffff);
    clear(this.grid);
    this.thumbs.forEach((t, i) => {
      const selected = i === this.current.skin;
      const b = el(
        'button',
        {
          class: `character-option${selected ? ' selected' : ''}`,
          attrs: {
            type: 'button',
            role: 'radio',
            'aria-checked': String(selected),
            'aria-label': `Character ${i + 1}`,
          },
        },
        [copyOf(t)],
      );
      if (selected) b.style.setProperty('--accent-pick', accent);
      b.addEventListener('click', () => this.set({ ...this.current, skin: i }));
      this.grid.appendChild(b);
    });
    const paint = unpackPaint(this.current.paint);
    for (const row of ROWS) {
      const box = byId<HTMLDivElement>(row.id);
      clear(box);
      const pick = (v: number): void =>
        this.set({ ...this.current, paint: packPaint({ ...paint, [row.slot]: v }) });
      box.appendChild(this.swatch(`${row.name}: model's own`, null, paint[row.slot] === 0, () => pick(0)));
      row.palette.forEach((c, i) =>
        box.appendChild(this.swatch(`${row.name} ${i + 1}`, c, paint[row.slot] === i + 1, () => pick(i + 1))),
      );
    }
    const helmets = byId<HTMLDivElement>('helmet-row');
    clear(helmets);
    const helmetNames = [
      "Model's own",
      'None',
      'Tactical',
      'Motorbike',
      'Cycling',
      'Hard hat',
      'Riot',
      'Police cap',
    ];
    helmetNames.slice(0, HELMETS.length + 2).forEach((label, i) => {
      const selected = this.current.gear === i;
      const b = el('button', {
        class: `helmet-chip${selected ? ' selected' : ''}`,
        text: label,
        attrs: { type: 'button', role: 'radio', 'aria-checked': String(selected) },
      });
      b.addEventListener('click', () => this.set({ ...this.current, gear: i }));
      helmets.appendChild(b);
    });
    clear(this.swatches);
    ACCENT_COLORS.forEach((c, i) => {
      this.swatches.appendChild(
        this.swatch(`Accent ${i + 1}`, c, i === this.current.accent, () =>
          this.set({ ...this.current, accent: i }),
        ),
      );
    });
    this.portrait.style.setProperty('--accent-pick', accent);
    this.schedulePreview();
  }

  /** Live preview + menu portrait (debounced: a render takes a few ms). */
  private schedulePreview(): void {
    window.clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(() => {
      const canvas = this.preview(this.current);
      clear(this.previewBox);
      this.previewBox.appendChild(canvas);
      clear(this.portrait);
      this.portrait.appendChild(copyOf(canvas));
    }, 30);
  }
}
