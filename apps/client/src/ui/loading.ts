/** Loading screen with progress bar (asset preloading). */
import { byId } from './dom';

export class LoadingScreen {
  private readonly root = byId<HTMLDivElement>('loading');
  private readonly bar = byId<HTMLDivElement>('loading-bar');
  private readonly label = byId<HTMLDivElement>('loading-label');

  setProgress(fraction: number, label?: string): void {
    const pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
    this.bar.style.width = `${pct}%`;
    this.label.textContent = label ?? `Loading… ${pct}%`;
  }

  hide(): void {
    this.root.classList.add('fade-out');
    window.setTimeout(() => this.root.classList.add('hidden'), 450);
  }
}
