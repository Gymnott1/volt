/**
 * Controls panel (H, the "?" button, pause menu or main menu): every control for keyboard & mouse,
 * gamepad or touch, generated from input/bindings.ts.
 */
import { BINDINGS, GROUP_ORDER, type Action } from '../input/bindings';
import type { InputDevice } from '../input/input';
import { keyCaps } from './components/keyCaps';
import { Segmented } from './components/segmented';
import { byId, clear, el, show } from './dom';

const DEVICES: { value: InputDevice; label: string }[] = [
  { value: 'kbm', label: 'Keyboard & mouse' },
  { value: 'gamepad', label: 'Gamepad' },
  { value: 'touch', label: 'Touch' },
];

/** Fills `list` with the controls for `device` (optionally only some actions). */
export function renderControls(list: HTMLElement, device: InputDevice, only?: readonly Action[]): void {
  clear(list);
  for (const group of GROUP_ORDER) {
    const rows = (Object.keys(BINDINGS) as Action[]).filter(
      (a) => BINDINGS[a].group === group && BINDINGS[a][device].length > 0 && (!only || only.includes(a)),
    );
    if (rows.length === 0) continue;
    if (!only) list.appendChild(el('li', { class: 'controls-group', text: group }));
    for (const a of rows) {
      list.appendChild(
        el('li', { class: 'controls-row' }, [
          el('span', { class: 'controls-label', text: BINDINGS[a].label }),
          keyCaps(BINDINGS[a][device], device),
        ]),
      );
    }
  }
}

export class ControlsPanel {
  private readonly root = byId<HTMLDivElement>('controls-panel');
  private readonly list = byId<HTMLUListElement>('controls-list');
  private readonly tabs: Segmented<InputDevice>;
  onClose: () => void = () => {};

  constructor() {
    this.tabs = new Segmented({
      options: DEVICES,
      value: 'kbm',
      label: 'Input device',
      onChange: (d) => renderControls(this.list, d),
    });
    byId('controls-tabs').replaceWith(this.tabs.el);
    this.tabs.el.id = 'controls-tabs';
    byId<HTMLButtonElement>('controls-close').addEventListener('click', () => this.close());
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(device: InputDevice): void {
    this.tabs.value = device;
    renderControls(this.list, device);
    show(this.root, true);
    byId<HTMLButtonElement>('controls-close').focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    show(this.root, false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.onClose();
  }

  toggle(device: InputDevice): void {
    if (this.isOpen) this.close();
    else this.open(device);
  }
}
