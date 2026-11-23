/** In-game Esc menu: resume, controls, settings, leave match. The match keeps running (it's online). */
import { byId, show } from './dom';

export class PauseMenu {
  private readonly root = byId<HTMLDivElement>('pause-menu');
  onResume: () => void = () => {};
  onSettings: () => void = () => {};
  onControls: () => void = () => {};
  onTargets: () => void = () => {};
  onLeave: () => void = () => {};

  constructor() {
    byId<HTMLButtonElement>('pause-resume').addEventListener('click', () => this.onResume());
    byId<HTMLButtonElement>('pause-settings').addEventListener('click', () => this.onSettings());
    byId<HTMLButtonElement>('pause-controls').addEventListener('click', () => this.onControls());
    byId<HTMLButtonElement>('pause-targets').addEventListener('click', () => this.onTargets());
    byId<HTMLButtonElement>('pause-leave').addEventListener('click', () => this.onLeave());
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  setOpen(open: boolean): void {
    show(this.root, open);
  }
}
