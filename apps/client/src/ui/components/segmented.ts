/** Segmented control (tabs): role="tablist", arrow keys move between options. */
import { el } from '../dom';

export interface SegmentedProps<T extends string> {
  options: readonly { value: T; label: string }[];
  value: T;
  label: string;
  onChange?: (value: T) => void;
}

export class Segmented<T extends string> {
  readonly el: HTMLDivElement;
  private readonly buttons: HTMLButtonElement[] = [];
  private current: T;
  onChange: (value: T) => void;

  constructor(private readonly props: SegmentedProps<T>) {
    this.current = props.value;
    this.onChange = props.onChange ?? (() => {});
    this.el = el('div', { class: 'ui-segmented', attrs: { role: 'tablist', 'aria-label': props.label } });
    props.options.forEach((o, i) => {
      const b = el('button', { class: 'ui-seg', text: o.label, attrs: { type: 'button', role: 'tab' } });
      b.addEventListener('click', () => this.select(o.value, true));
      b.addEventListener('keydown', (e) => {
        const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        e.stopPropagation();
        const n = props.options.length;
        const next = props.options[(i + dir + n) % n];
        if (next) {
          this.select(next.value, true);
          this.buttons[(i + dir + n) % n]?.focus();
        }
      });
      this.buttons.push(b);
      this.el.appendChild(b);
    });
    this.render();
  }

  get value(): T {
    return this.current;
  }

  set value(v: T) {
    this.current = v;
    this.render();
  }

  private select(v: T, notify: boolean): void {
    const changed = v !== this.current;
    this.current = v;
    this.render();
    if (notify && changed) this.onChange(v);
  }

  private render(): void {
    this.props.options.forEach((o, i) => {
      const b = this.buttons[i];
      if (!b) return;
      const on = o.value === this.current;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
  }
}
