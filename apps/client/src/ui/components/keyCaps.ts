/** Key-cap glyphs ("Shift", "E", gamepad "A" in green…) for prompts, tips and the controls list. */
import { keyClass } from '../../input/bindings';
import type { InputDevice } from '../../input/input';
import { el } from '../dom';

export function keyCap(key: string, device: InputDevice): HTMLElement {
  const cls = keyClass(key, device);
  return el('kbd', { class: `ui-key${cls ? ` ${cls}` : ''}`, text: key });
}

/** "E" or "V / Right click" as caps separated by a thin slash. */
export function keyCaps(keys: readonly string[], device: InputDevice): HTMLElement {
  const wrap = el('span', { class: 'ui-keys' });
  keys.forEach((k, i) => {
    if (i > 0) wrap.appendChild(el('span', { class: 'ui-keys-or', text: '/' }));
    wrap.appendChild(keyCap(k, device));
  });
  return wrap;
}
