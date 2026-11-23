/**
 * One table of every control, per device. Drives the controls panel, the menu list, the in-game
 * key prompts and pickup hints, so what the game *says* always matches what the keys *do*
 * (input.ts / gamepad.ts / touch.ts).
 */
import type { InputDevice } from './input';

export type Action =
  | 'move'
  | 'aim'
  | 'scope'
  | 'attack'
  | 'sprint'
  | 'jump'
  | 'roll'
  | 'crouch'
  | 'interact'
  | 'reload'
  | 'grenade'
  | 'barrier'
  | 'swap'
  | 'slots'
  | 'drop'
  | 'look'
  | 'tilt'
  | 'zoom'
  | 'resetView'
  | 'cameraMode'
  | 'map'
  | 'mapZoom'
  | 'scores'
  | 'help'
  | 'network'
  | 'targets'
  | 'profile'
  | 'pause';

export type ControlGroup = 'Move' | 'Fight' | 'Stealth & items' | 'Camera' | 'Game';

export interface Binding {
  label: string;
  group: ControlGroup;
  /** Key / button names; empty = not available on that device. */
  kbm: string[];
  gamepad: string[];
  touch: string[];
}

export const BINDINGS: Record<Action, Binding> = {
  move: { label: 'Move', group: 'Move', kbm: ['W A S D'], gamepad: ['LS'], touch: ['Left stick'] },
  sprint: { label: 'Sprint', group: 'Move', kbm: ['Shift'], gamepad: ['LT'], touch: ['Push stick fully'] },
  jump: {
    label: 'Jump · climb onto cars & crates',
    group: 'Move',
    kbm: ['Space'],
    gamepad: ['A'],
    touch: ['JUMP'],
  },
  roll: { label: 'Dodge roll', group: 'Move', kbm: ['V', 'Right click'], gamepad: ['B'], touch: ['ROLL'] },
  aim: { label: 'Aim', group: 'Fight', kbm: ['Mouse'], gamepad: ['RS'], touch: ['Right stick'] },
  scope: {
    label: 'Scope (sniper / rifle)',
    group: 'Fight',
    kbm: ['Hold right click'],
    gamepad: ['Hold LT'],
    touch: ['SCOPE'],
  },
  attack: {
    label: 'Attack / shoot',
    group: 'Fight',
    kbm: ['Left click'],
    gamepad: ['RT'],
    touch: ['Push right stick'],
  },
  reload: { label: 'Reload', group: 'Fight', kbm: ['R'], gamepad: ['LB'], touch: ['RELOAD'] },
  grenade: { label: 'Throw grenade', group: 'Fight', kbm: ['F'], gamepad: ['RB'], touch: ['NADE'] },
  barrier: {
    label: 'Shield: tap = wall · hold = 360° dome',
    group: 'Fight',
    kbm: ['B'],
    gamepad: ['D-pad ↓'],
    touch: ['WALL'],
  },
  swap: { label: 'Next weapon', group: 'Fight', kbm: ['Q'], gamepad: ['Y'], touch: ['SWAP'] },
  slots: { label: 'Fists / melee / gun', group: 'Fight', kbm: ['1', '2', '3'], gamepad: [], touch: [] },
  crouch: {
    label: 'Crouch / sneak',
    group: 'Stealth & items',
    kbm: ['C'],
    gamepad: ['L3'],
    touch: ['CROUCH'],
  },
  interact: {
    label: 'Pick up · grab a weapon · hide in dumpster',
    group: 'Stealth & items',
    kbm: ['E'],
    gamepad: ['X'],
    touch: ['USE'],
  },
  drop: { label: 'Drop weapon', group: 'Stealth & items', kbm: ['G'], gamepad: [], touch: [] },
  look: {
    label: 'Look around (360°)',
    group: 'Camera',
    kbm: ['Right drag', 'Z', 'X'],
    gamepad: ['D-pad ← →'],
    touch: ['Drag empty screen'],
  },
  tilt: {
    label: 'Tilt view',
    group: 'Camera',
    kbm: ['Right drag ↕', 'PgUp', 'PgDn'],
    gamepad: [],
    touch: ['Drag ↕'],
  },
  zoom: { label: 'Zoom', group: 'Camera', kbm: ['Wheel'], gamepad: ['D-pad ↑'], touch: ['Pinch'] },
  resetView: { label: 'Reset view', group: 'Camera', kbm: ['Home'], gamepad: [], touch: [] },
  cameraMode: {
    label: 'Camera: top-down / shoulder / first person',
    group: 'Camera',
    kbm: ['T'],
    gamepad: ['R3'],
    touch: ['CAM'],
  },
  map: { label: 'Big map', group: 'Game', kbm: ['M'], gamepad: [], touch: ['Tap the map'] },
  mapZoom: {
    label: 'Zoom map',
    group: 'Game',
    kbm: ['Wheel on map', '+', '−'],
    gamepad: [],
    touch: ['+ / − on the map'],
  },
  scores: { label: 'Scoreboard', group: 'Game', kbm: ['Tab'], gamepad: ['Back'], touch: ['SCORES'] },
  profile: {
    label: 'Your profile & stats',
    group: 'Game',
    kbm: ['P'],
    gamepad: ['Start → Your profile'],
    touch: ['II → Your profile'],
  },
  targets: {
    label: 'Targets · golden search',
    group: 'Game',
    kbm: ['J'],
    gamepad: ['Start → Targets'],
    touch: ['II → Targets'],
  },
  network: {
    label: 'Connection status',
    group: 'Game',
    kbm: ['N', 'Click ping'],
    gamepad: [],
    touch: ['Tap ping'],
  },
  help: { label: 'Controls', group: 'Game', kbm: ['H'], gamepad: [], touch: ['?'] },
  pause: { label: 'Menu', group: 'Game', kbm: ['Esc'], gamepad: ['Start'], touch: ['II'] },
};

export const GROUP_ORDER: readonly ControlGroup[] = ['Move', 'Fight', 'Stealth & items', 'Camera', 'Game'];

export function keysFor(action: Action, device: InputDevice): string[] {
  return BINDINGS[action][device];
}

/** Short prompt text, e.g. "Press E" / "Press X" / "Tap USE". */
export function promptFor(action: Action, device: InputDevice): string {
  const k = keysFor(action, device)[0];
  if (!k) return '';
  return device === 'touch' ? `Tap ${k}` : `Press ${k}`;
}

/** Gamepad face buttons get their colour in the UI (only on the gamepad). */
export function keyClass(key: string, device: InputDevice): string {
  const pad: Record<string, string> = { A: 'pad-a', B: 'pad-b', X: 'pad-x', Y: 'pad-y' };
  return (device === 'gamepad' ? pad[key] : undefined) ?? '';
}
