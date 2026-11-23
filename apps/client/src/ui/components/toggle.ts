/** Switch toggle (replaces checkboxes): role="switch", Space / Enter / click / tap. */
import { el } from '../dom';

export interface ToggleProps {
  checked: boolean;
  label: string;
  onChange?: (checked: boolean) => void;
}

export class Toggle {
  readonly el: HTMLButtonElement;
  private state: boolean;
  onChange: (checked: boolean) => void;

  constructor(props: ToggleProps) {
    this.state = props.checked;
    this.onChange = props.onChange ?? (() => {});
    this.el = el(
      'button',
      { class: 'ui-toggle', attrs: { type: 'button', role: 'switch', 'aria-label': props.label } },
      [el('span', { class: 'ui-toggle-knob', attrs: { 'aria-hidden': 'true' } })],
    );
    this.el.addEventListener('click', () => {
      this.checked = !this.state;
      this.onChange(this.state);
    });
    this.render();
  }

  static mount(placeholder: HTMLElement, props: ToggleProps): Toggle {
    const t = new Toggle(props);
    t.el.id = placeholder.id;
    placeholder.replaceWith(t.el);
    return t;
  }

  get checked(): boolean {
    return this.state;
  }

  set checked(v: boolean) {
    this.state = v;
    this.render();
  }

  private render(): void {
    this.el.setAttribute('aria-checked', String(this.state));
    this.el.classList.toggle('on', this.state);
  }
}
