/** Theme picker (Settings): a radio grid of theme cards with their coin art and colours. */
import { coinSvg, THEME_DEFS, THEMES, type ThemeId } from './themes';
import { el } from './dom';

export class ThemePicker {
  readonly el: HTMLDivElement;
  private readonly cards = new Map<ThemeId, HTMLButtonElement>();
  private current: ThemeId;

  constructor(
    value: ThemeId,
    private readonly onChange: (id: ThemeId) => void,
  ) {
    this.current = value;
    this.el = el('div', { class: 'theme-grid', attrs: { role: 'radiogroup', 'aria-label': 'Theme' } });
    THEMES.forEach((id, i) => {
      const def = THEME_DEFS[id];
      const coin = el('div', { class: 'theme-coin', attrs: { 'aria-hidden': 'true' } });
      coin.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(coinSvg(id))}")`;
      const swatches = el('div', { class: 'theme-swatches', attrs: { 'aria-hidden': 'true' } });
      for (const c of [def.vars.accent, def.vars.accent2, def.vars.bgHi]) {
        const s = el('i');
        s.style.background = c;
        swatches.appendChild(s);
      }
      const card = el(
        'button',
        { class: 'theme-card', attrs: { type: 'button', role: 'radio', title: def.tagline } },
        [coin, el('span', { class: 'theme-name', text: def.label }), swatches],
      );
      card.addEventListener('click', () => this.select(id));
      card.addEventListener('keydown', (e) => {
        const dir =
          e.key === 'ArrowRight' || e.key === 'ArrowDown'
            ? 1
            : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
              ? -1
              : 0;
        if (!dir) return;
        e.preventDefault();
        e.stopPropagation();
        const next = THEMES[(i + dir + THEMES.length) % THEMES.length];
        if (next) {
          this.select(next);
          this.cards.get(next)?.focus();
        }
      });
      this.cards.set(id, card);
      this.el.appendChild(card);
    });
    this.render();
  }

  static mount(placeholder: HTMLElement, value: ThemeId, onChange: (id: ThemeId) => void): ThemePicker {
    const p = new ThemePicker(value, onChange);
    placeholder.replaceWith(p.el);
    p.el.id = placeholder.id;
    return p;
  }

  get value(): ThemeId {
    return this.current;
  }

  private select(id: ThemeId): void {
    if (id === this.current) return;
    this.current = id;
    this.render();
    this.onChange(id);
  }

  private render(): void {
    for (const [id, card] of this.cards) {
      const on = id === this.current;
      card.setAttribute('aria-checked', String(on));
      card.tabIndex = on ? 0 : -1;
    }
  }
}
