/**
 * Slider (replaces <input type="range">): role="slider", drag with mouse / touch / pen,
 * arrows, Page Up / Down, Home / End. Shows its value next to the track.
 */
import { el } from '../dom';

export interface SliderProps {
  min: number;
  max: number;
  step: number;
  value: number;
  label: string;
  /** Value text (default: the number itself). */
  format?: (v: number) => string;
  onChange?: (value: number) => void;
}

export class Slider {
  readonly el: HTMLDivElement;
  private readonly track: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly thumb: HTMLDivElement;
  private readonly valueText: HTMLSpanElement;
  private current: number;
  onChange: (value: number) => void;

  constructor(private readonly props: SliderProps) {
    this.current = props.value;
    this.onChange = props.onChange ?? (() => {});
    this.fill = el('div', { class: 'ui-slider-fill' });
    this.thumb = el('div', { class: 'ui-slider-thumb' });
    this.track = el('div', { class: 'ui-slider-track' }, [this.fill, this.thumb]);
    this.valueText = el('span', { class: 'ui-slider-value' });
    this.el = el(
      'div',
      {
        class: 'ui-slider',
        attrs: {
          role: 'slider',
          tabindex: '0',
          'aria-label': props.label,
          'aria-valuemin': String(props.min),
          'aria-valuemax': String(props.max),
        },
      },
      [this.track, this.valueText],
    );
    this.track.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.el.focus();
      this.track.setPointerCapture(e.pointerId);
      this.fromPointer(e.clientX);
      const move = (ev: PointerEvent): void => this.fromPointer(ev.clientX);
      const up = (): void => {
        this.track.removeEventListener('pointermove', move);
        this.track.removeEventListener('pointerup', up);
        this.track.removeEventListener('pointercancel', up);
      };
      this.track.addEventListener('pointermove', move);
      this.track.addEventListener('pointerup', up);
      this.track.addEventListener('pointercancel', up);
    });
    this.el.addEventListener('keydown', (e) => {
      const { step, min, max } = this.props;
      const big = (max - min) / 10;
      const next: Record<string, number> = {
        ArrowRight: this.current + step,
        ArrowUp: this.current + step,
        ArrowLeft: this.current - step,
        ArrowDown: this.current - step,
        PageUp: this.current + big,
        PageDown: this.current - big,
        Home: min,
        End: max,
      };
      const v = next[e.key];
      if (v === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      this.set(v, true);
    });
    this.render();
  }

  static mount(placeholder: HTMLElement, props: SliderProps): Slider {
    const s = new Slider(props);
    s.el.id = placeholder.id;
    placeholder.replaceWith(s.el);
    return s;
  }

  get value(): number {
    return this.current;
  }

  set value(v: number) {
    this.set(v, false);
  }

  private fromPointer(clientX: number): void {
    const r = this.track.getBoundingClientRect();
    const k = r.width > 0 ? (clientX - r.left) / r.width : 0;
    this.set(this.props.min + k * (this.props.max - this.props.min), true);
  }

  private set(v: number, notify: boolean): void {
    const { min, max, step } = this.props;
    const snapped = Math.min(max, Math.max(min, Math.round((v - min) / step) * step + min));
    const changed = snapped !== this.current;
    this.current = snapped;
    this.render();
    if (notify && changed) this.onChange(snapped);
  }

  private render(): void {
    const { min, max, format } = this.props;
    const pct = max > min ? ((this.current - min) / (max - min)) * 100 : 0;
    this.fill.style.width = `${pct}%`;
    this.thumb.style.left = `${pct}%`;
    const text = format ? format(this.current) : String(this.current);
    this.valueText.textContent = text;
    this.el.setAttribute('aria-valuenow', String(this.current));
    this.el.setAttribute('aria-valuetext', text);
  }
}
