/**
 * Custom select (replaces native <select>): themed, touch-friendly, keyboard accessible
 * (combobox + listbox roles, arrows / Home / End / Enter / Escape, type-ahead), optional search
 * for long lists. Text is set with textContent only.
 */
import { clear, el } from '../dom';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

export interface SelectProps<T extends string> {
  options: readonly SelectOption<T>[];
  value: T;
  /** Accessible name (e.g. "Country"). */
  label: string;
  /** Adds a filter box at the top of the list (long lists such as countries). */
  searchable?: boolean;
  placeholder?: string;
  onChange?: (value: T) => void;
}

let uid = 0;
/** Only one select is open at a time. */
let openSelect: { owner: unknown; close: () => void } | null = null;

export class Select<T extends string> {
  readonly el: HTMLDivElement;
  private readonly trigger: HTMLButtonElement;
  private readonly valueText: HTMLSpanElement;
  private readonly pop: HTMLDivElement;
  private readonly list: HTMLUListElement;
  private readonly search: HTMLInputElement | null;
  private options: SelectOption<T>[];
  private current: T;
  private visible: SelectOption<T>[] = [];
  private active = 0;
  private typed = '';
  private typedAt = 0;
  private readonly id = `ui-select-${(uid += 1)}`;
  onChange: (value: T) => void;

  constructor(private readonly props: SelectProps<T>) {
    this.options = [...props.options];
    this.current = props.value;
    this.onChange = props.onChange ?? (() => {});
    this.valueText = el('span', { class: 'ui-select-value' });
    this.trigger = el(
      'button',
      {
        class: 'ui-select-trigger',
        attrs: {
          type: 'button',
          role: 'combobox',
          'aria-haspopup': 'listbox',
          'aria-expanded': 'false',
          'aria-controls': `${this.id}-list`,
          'aria-label': props.label,
        },
      },
      [this.valueText, el('span', { class: 'ui-select-chevron', attrs: { 'aria-hidden': 'true' } })],
    );
    this.list = el('ul', {
      class: 'ui-select-list',
      attrs: { role: 'listbox', id: `${this.id}-list`, 'aria-label': props.label, tabindex: '-1' },
    });
    this.search = props.searchable
      ? el('input', {
          class: 'ui-select-search',
          attrs: {
            type: 'text',
            placeholder: 'Search…',
            'aria-label': `Search ${props.label}`,
            spellcheck: 'false',
          },
        })
      : null;
    this.pop = el('div', { class: 'ui-select-pop hidden' }, [this.search, this.list]);
    this.el = el('div', { class: 'ui-select' }, [this.trigger, this.pop]);

    this.trigger.addEventListener('click', () => (this.isOpen ? this.close() : this.open()));
    this.trigger.addEventListener('keydown', (e) => this.onTriggerKey(e));
    this.list.addEventListener('keydown', (e) => this.onListKey(e));
    this.search?.addEventListener('input', () => this.renderList());
    this.search?.addEventListener('keydown', (e) => this.onListKey(e));
    this.list.addEventListener('click', (e) => {
      const li = e.target instanceof Element ? e.target.closest('li') : null;
      const idx = li ? Number(li.dataset.index) : -1;
      const opt = this.visible[idx];
      if (opt) this.choose(opt.value);
    });
    this.list.addEventListener('pointermove', (e) => {
      const li = e.target instanceof Element ? e.target.closest('li') : null;
      if (li) this.setActive(Number(li.dataset.index), false);
    });
    this.renderValue();
  }

  /** Replaces a placeholder element with this select. */
  static mount<T extends string>(placeholder: HTMLElement, props: SelectProps<T>): Select<T> {
    const s = new Select(props);
    s.el.id = placeholder.id;
    placeholder.replaceWith(s.el);
    return s;
  }

  get value(): T {
    return this.current;
  }

  set value(v: T) {
    this.current = v;
    this.renderValue();
  }

  setOptions(options: readonly SelectOption<T>[], value?: T): void {
    this.options = [...options];
    if (value !== undefined) this.current = value;
    this.renderValue();
    if (this.isOpen) this.renderList();
  }

  get isOpen(): boolean {
    return !this.pop.classList.contains('hidden');
  }

  focus(): void {
    this.trigger.focus();
  }

  private renderValue(): void {
    const opt = this.options.find((o) => o.value === this.current);
    this.valueText.textContent = opt?.label ?? this.props.placeholder ?? 'Select…';
    this.el.classList.toggle('empty', !opt);
  }

  private renderList(): void {
    const q = (this.search?.value ?? '').trim().toLowerCase();
    this.visible = q ? this.options.filter((o) => o.label.toLowerCase().includes(q)) : this.options;
    clear(this.list);
    this.visible.forEach((o, i) => {
      const selected = o.value === this.current;
      const li = el('li', {
        class: `ui-select-option${selected ? ' selected' : ''}`,
        text: o.label,
        attrs: { role: 'option', id: `${this.id}-o${i}`, 'aria-selected': String(selected) },
      });
      li.dataset.index = String(i);
      this.list.appendChild(li);
    });
    if (this.visible.length === 0)
      this.list.appendChild(el('li', { class: 'ui-select-empty', text: 'No matches' }));
    const sel = this.visible.findIndex((o) => o.value === this.current);
    this.setActive(q ? 0 : Math.max(0, sel), true);
  }

  private setActive(i: number, scroll: boolean): void {
    if (this.visible.length === 0) return;
    this.active = Math.max(0, Math.min(this.visible.length - 1, i));
    for (const li of this.list.children) li.classList.remove('active');
    const li = this.list.children[this.active];
    if (li instanceof HTMLElement) {
      li.classList.add('active');
      this.list.setAttribute('aria-activedescendant', li.id);
      if (scroll) li.scrollIntoView({ block: 'nearest' });
    }
  }

  open(): void {
    if (this.isOpen) return;
    openSelect?.close();
    openSelect = { owner: this, close: () => this.close(false) };
    if (this.search) this.search.value = '';
    this.pop.classList.remove('hidden');
    this.trigger.setAttribute('aria-expanded', 'true');
    // Open upward when there's no room below.
    const r = this.trigger.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    this.el.classList.toggle('up', below < 260 && r.top > below);
    this.renderList();
    (this.search ?? this.list).focus({ preventScroll: true });
    document.addEventListener('pointerdown', this.onOutside, true);
  }

  close(refocus = true): void {
    if (!this.isOpen) return;
    this.pop.classList.add('hidden');
    this.trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', this.onOutside, true);
    if (openSelect?.owner === this) openSelect = null;
    if (refocus) this.trigger.focus({ preventScroll: true });
  }

  private readonly onOutside = (e: PointerEvent): void => {
    if (e.target instanceof Node && this.el.contains(e.target)) return;
    this.close(false);
  };

  private choose(v: T): void {
    const changed = v !== this.current;
    this.current = v;
    this.renderValue();
    this.close();
    if (changed) this.onChange(v);
  }

  private onTriggerKey(e: KeyboardEvent): void {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      this.open();
      return;
    }
    // Type-ahead while closed: jump to the first match.
    if (e.key.length === 1 && /\S/.test(e.key)) {
      const opt = this.typeAhead(e.key);
      if (opt) this.choose(opt.value);
    }
  }

  private onListKey(e: KeyboardEvent): void {
    e.stopPropagation(); // never reaches the game
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        this.setActive(this.active + 1, true);
        return;
      case 'ArrowUp':
        e.preventDefault();
        this.setActive(this.active - 1, true);
        return;
      case 'PageDown':
        e.preventDefault();
        this.setActive(this.active + 8, true);
        return;
      case 'PageUp':
        e.preventDefault();
        this.setActive(this.active - 8, true);
        return;
      case 'Home':
        if (this.search) return;
        e.preventDefault();
        this.setActive(0, true);
        return;
      case 'End':
        if (this.search) return;
        e.preventDefault();
        this.setActive(this.visible.length - 1, true);
        return;
      case 'Enter': {
        e.preventDefault();
        const opt = this.visible[this.active];
        if (opt) this.choose(opt.value);
        return;
      }
      case 'Escape':
        e.preventDefault();
        this.close();
        return;
      case 'Tab':
        this.close(false);
        return;
      default:
        if (!this.search && e.key.length === 1 && /\S/.test(e.key)) {
          const opt = this.typeAhead(e.key);
          if (opt) this.setActive(this.visible.indexOf(opt), true);
        }
    }
  }

  private typeAhead(key: string): SelectOption<T> | undefined {
    const now = performance.now();
    this.typed = now - this.typedAt < 700 ? this.typed + key.toLowerCase() : key.toLowerCase();
    this.typedAt = now;
    const pool = this.isOpen ? this.visible : this.options;
    return pool.find((o) => o.label.toLowerCase().startsWith(this.typed));
  }
}
