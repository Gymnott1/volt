/**
 * Connection status UI: the signal chip in the HUD (bars + ping), a details panel (click the chip
 * or press N), and a warning banner when the connection is poor or lost.
 */
import { browserConnection, type NetGrade, type NetSnapshot } from '../net/netMonitor';
import { byId, clear, el, show } from './dom';

const GRADE_LABEL: Record<NetGrade, string> = {
  excellent: 'Excellent',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
  offline: 'Offline',
};
const GRADE_BARS: Record<NetGrade, number> = { excellent: 4, good: 3, fair: 2, poor: 1, offline: 0 };

export class NetStatusUi {
  private readonly chip = byId<HTMLButtonElement>('ping');
  private readonly chipText = byId<HTMLSpanElement>('ping-text');
  private readonly panel = byId<HTMLDivElement>('net-panel');
  private readonly rows = byId<HTMLDListElement>('net-rows');
  private readonly warning = byId<HTMLDivElement>('net-warning');
  private lastChip = '';
  private last: NetSnapshot | null = null;
  onToggle: (open: boolean) => void = () => {};

  constructor() {
    this.chip.addEventListener('click', () => this.toggle());
    byId<HTMLButtonElement>('net-close').addEventListener('click', () => this.close());
  }

  get isOpen(): boolean {
    return !this.panel.classList.contains('hidden');
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  open(): void {
    show(this.panel, true);
    if (this.last) this.renderPanel(this.last);
    this.onToggle(true);
  }

  close(): void {
    if (!this.isOpen) return;
    show(this.panel, false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.onToggle(false);
  }

  /** Called a couple of times per second with fresh numbers. */
  update(s: NetSnapshot, reconnecting: boolean): void {
    this.last = s;
    const ms = s.ping === null ? '—' : `${Math.round(s.ping)}`;
    const key = `${s.grade}|${ms}`;
    if (key !== this.lastChip) {
      this.lastChip = key;
      this.chipText.textContent = s.grade === 'offline' ? 'offline' : `${ms} ms`;
      this.chip.dataset.grade = s.grade;
      this.chip.dataset.bars = String(GRADE_BARS[s.grade]);
      this.chip.setAttribute('aria-label', `Connection ${GRADE_LABEL[s.grade]}, ${ms} ms. Show details`);
    }
    const warn = !reconnecting && (s.grade === 'poor' || s.grade === 'offline');
    if (warn) {
      this.warning.textContent =
        s.grade === 'offline'
          ? 'No connection — check your internet'
          : `Weak connection (${ms} ms) — you may see lag`;
    }
    show(this.warning, warn);
    if (this.isOpen) this.renderPanel(s);
  }

  private renderPanel(s: NetSnapshot): void {
    const rows: [string, string][] = [
      ['Status', GRADE_LABEL[s.grade]],
      ['Ping', s.ping === null ? '—' : `${Math.round(s.ping)} ms`],
      ['Jitter', `${Math.round(s.jitter)} ms`],
      ['Server updates', `${s.updatesPerSec} / s (of 20)`],
      ['Stalls (last minute)', `${s.stalls}`],
      ['Frame rate', `${s.fps} fps`],
      ['Internet', s.online ? 'Online' : 'Offline'],
    ];
    const conn = browserConnection();
    if (conn) rows.push(['Network type', conn]);
    clear(this.rows);
    for (const [k, v] of rows) {
      this.rows.appendChild(el('dt', { text: k }));
      this.rows.appendChild(el('dd', { text: v, class: k === 'Status' ? `grade-${s.grade}` : '' }));
    }
  }

  reset(): void {
    this.close();
    show(this.warning, false);
    this.lastChip = '';
  }
}

/** Quick server reachability check for the menu: HTTP round trip to /health. */
export async function measureServer(url: string): Promise<number | null> {
  const t0 = performance.now();
  try {
    const res = await fetch(`${url}/health`, { cache: 'no-store' });
    if (!res.ok) return null;
    return performance.now() - t0;
  } catch {
    return null;
  }
}
