/**
 * Targets panel (J, pause menu): hunt someone by their code, or use a golden tracker on any player
 * picked from a searchable list. The panel only sends intents — the server decides everything.
 */
import { PLAYER_CODE_LENGTH } from '@street-arena/shared';
import { Segmented } from './components/segmented';
import { byId, clear, el, show } from './dom';

export interface TargetsInfo {
  myCode: string;
  huntName: string | null;
  trackers: number;
  trackName: string | null;
  trackLeft: number;
  /** Everyone else in the match (from the public roster). */
  players: { id: string; name: string; isBot: boolean }[];
}

type Tab = 'hunt' | 'golden';

export class TargetsPanel {
  private readonly root = byId<HTMLDivElement>('targets-panel');
  private readonly huntTab = byId<HTMLDivElement>('targets-hunt');
  private readonly goldenTab = byId<HTMLDivElement>('targets-golden');
  private readonly codeInput = byId<HTMLInputElement>('hunt-code');
  private readonly myCode = byId<HTMLSpanElement>('my-code');
  private readonly huntStatus = byId<HTMLParagraphElement>('hunt-status');
  private readonly huntClear = byId<HTMLButtonElement>('hunt-clear');
  private readonly goldenStatus = byId<HTMLParagraphElement>('golden-status');
  private readonly search = byId<HTMLInputElement>('golden-search');
  private readonly list = byId<HTMLUListElement>('golden-list');
  private readonly tabs: Segmented<Tab>;
  private info: TargetsInfo | null = null;
  private lastListKey = '';
  onHunt: (code: string) => void = () => {};
  onTrack: (playerId: string) => void = () => {};
  onShareCode: (code: string) => void = () => {};
  onToggle: (open: boolean) => void = () => {};

  constructor() {
    this.tabs = new Segmented<Tab>({
      options: [
        { value: 'hunt', label: 'Hunt by code' },
        { value: 'golden', label: 'Golden search' },
      ],
      value: 'hunt',
      label: 'Targets',
      onChange: (t) => this.showTab(t),
    });
    byId('targets-tabs').replaceWith(this.tabs.el);
    this.tabs.el.id = 'targets-tabs';
    this.codeInput.maxLength = PLAYER_CODE_LENGTH;
    this.codeInput.addEventListener('input', () => {
      // Codes use capitals and digits only; normalise as the player types.
      this.codeInput.value = this.codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });
    byId<HTMLFormElement>('hunt-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = this.codeInput.value.trim().replace(/[01IO]/g, '');
      if (code.length !== PLAYER_CODE_LENGTH) {
        this.huntStatus.textContent = `Codes have ${PLAYER_CODE_LENGTH} letters / digits.`;
        return;
      }
      this.onHunt(code);
      this.codeInput.value = '';
    });
    this.huntClear.addEventListener('click', () => this.onHunt('-'));
    byId<HTMLButtonElement>('my-code-share').addEventListener('click', () => {
      if (this.info) this.onShareCode(this.info.myCode);
    });
    this.search.addEventListener('input', () => {
      this.lastListKey = '';
      if (this.info) this.renderGolden(this.info);
    });
    byId<HTMLButtonElement>('targets-close').addEventListener('click', () => this.close());
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      }
      e.stopPropagation(); // typing a code never moves your player
    });
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(tab?: Tab): void {
    if (tab) {
      this.tabs.value = tab;
      this.showTab(tab);
    }
    show(this.root, true);
    this.lastListKey = '';
    if (this.info) this.update(this.info);
    this.onToggle(true);
  }

  close(): void {
    if (!this.isOpen) return;
    show(this.root, false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.onToggle(false);
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  private showTab(t: Tab): void {
    show(this.huntTab, t === 'hunt');
    show(this.goldenTab, t === 'golden');
  }

  /** Server feedback for the hunt tab ("not found" etc.). */
  setHuntMessage(text: string): void {
    this.huntStatus.textContent = text;
  }

  update(info: TargetsInfo): void {
    this.info = info;
    if (!this.isOpen) return;
    this.myCode.textContent = info.myCode || '…';
    if (info.huntName) this.huntStatus.textContent = `Hunting ${info.huntName} — they ping on your map.`;
    show(this.huntClear, info.huntName !== null);
    this.renderGolden(info);
  }

  private renderGolden(info: TargetsInfo): void {
    this.goldenStatus.textContent = info.trackName
      ? `Tracking ${info.trackName} — ${info.trackLeft}s left. Follow the gold route.`
      : info.trackers > 0
        ? 'You have a golden tracker. Pick anyone to see them live and get a route to them.'
        : 'Find the golden tracker on the map (gold pad) to use Golden search.';
    const q = this.search.value.trim().toLowerCase();
    const rows = info.players.filter((p) => p.name.toLowerCase().includes(q));
    const key = `${q}|${info.trackers}|${rows.map((r) => r.id + r.name).join(',')}`;
    if (key === this.lastListKey) return;
    this.lastListKey = key;
    clear(this.list);
    for (const p of rows) {
      const btn = el('button', {
        class: 'btn ghost small',
        text: 'Track',
        attrs: { type: 'button' },
      });
      btn.disabled = info.trackers <= 0;
      btn.addEventListener('click', () => {
        this.onTrack(p.id);
        this.close();
      });
      this.list.appendChild(
        el('li', { class: 'golden-row' }, [
          el('span', { class: p.isBot ? 'golden-name bot' : 'golden-name', text: p.name }),
          btn,
        ]),
      );
    }
    if (rows.length === 0)
      this.list.appendChild(el('li', { class: 'golden-empty', text: 'No players found' }));
  }
}
