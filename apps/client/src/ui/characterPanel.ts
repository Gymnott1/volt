/**
 * Character picker: choose your character (portraits rendered from the real models) and an accent
 * colour (ground ring). Saved locally and sent with sign-in; the server validates it.
 */
import { ACCENT_COLORS } from '@street-arena/shared';
import { byId, clear, el, show } from './dom';

export interface Look {
  skin: number;
  accent: number;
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
        };
      }
    }
  } catch {
    // fall through to a random look
  }
  return {
    skin: Math.floor(Math.random() * Math.max(1, count)),
    accent: Math.floor(Math.random() * ACCENT_COLORS.length),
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

export class CharacterPanel {
  private readonly root = byId<HTMLDivElement>('character-panel');
  private readonly grid = byId<HTMLDivElement>('character-grid');
  private readonly swatches = byId<HTMLDivElement>('accent-row');
  private readonly portrait = byId<HTMLButtonElement>('menu-character');
  private current: Look;
  onClose: () => void = () => {};

  constructor(private readonly thumbs: HTMLCanvasElement[]) {
    this.current = loadLook(thumbs.length);
    byId<HTMLButtonElement>('character-close').addEventListener('click', () => this.close());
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
    clear(this.swatches);
    ACCENT_COLORS.forEach((c, i) => {
      const selected = i === this.current.accent;
      const s = el('button', {
        class: `accent-swatch${selected ? ' selected' : ''}`,
        attrs: {
          type: 'button',
          role: 'radio',
          'aria-checked': String(selected),
          'aria-label': `Accent ${i + 1}`,
        },
      });
      s.style.background = hex(c);
      s.addEventListener('click', () => this.set({ ...this.current, accent: i }));
      this.swatches.appendChild(s);
    });
    // Menu portrait (next to the name box).
    clear(this.portrait);
    const t = this.thumbs[this.current.skin];
    if (t) this.portrait.appendChild(copyOf(t));
    this.portrait.style.setProperty('--accent-pick', accent);
  }
}
