/**
 * Targets panel (J, pause menu): open / close your own hunt code (off by default, with an expiry
 * and a hunter limit), hunt someone by their code, or use a golden tracker on any player picked
 * from a searchable list. The panel only sends intents — the server decides everything.
 */
import { HUNT_CODE_MAX_HUNTERS, HUNT_CODE_MINUTES, PLAYER_CODE_LENGTH } from '@street-arena/shared';
import { Segmented } from './components/segmented';
import { byId, clear, el, show } from './dom';

/** Your own code as the server last reported it. */
export interface MyCodeInfo {
  /** '' while closed. */
  code: string;
  /** Seconds until it closes by itself. */
  secondsLeft: number;
  maxHunters: number;
  hunters: number;
}

export interface TargetsInfo {
  myCode: MyCodeInfo;
  huntName: string | null;
  trackers: number;
  trackName: string | null;
  trackLeft: number;
  /** Everyone else in the match (from the public roster). */
  players: { id: string; name: string; isBot: boolean }[];
}

type Tab = 'hunt' | 'golden';
type Minutes = `${(typeof HUNT_CODE_MINUTES)[number]}`;
type MaxHunters = `${(typeof HUNT_CODE_MAX_HUNTERS)[number]}`;

const CODE_PREFS_KEY = 'volt-district.code-prefs';

function formatLeft(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

export class TargetsPanel {
  private readonly root = byId<HTMLDivElement>('targets-panel');
  private readonly huntTab = byId<HTMLDivElement>('targets-hunt');
  private readonly goldenTab = byId<HTMLDivElement>('targets-golden');
  private readonly codeInput = byId<HTMLInputElement>('hunt-code');
  private readonly myCode = byId<HTMLSpanElement>('my-code');
  private readonly myCodeMeta = byId<HTMLSpanElement>('my-code-meta');
  private readonly codeClosed = byId<HTMLDivElement>('my-code-closed');
  private readonly codeOpenRow = byId<HTMLDivElement>('my-code-open-row');
  private readonly minutes: Segmented<Minutes>;
  private readonly maxHunters: Segmented<MaxHunters>;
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
  /** "<minutes>x<max>" opens a fresh code, "off" closes it. */
  onMyCode: (value: string) => void = () => {};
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
    const prefs = loadCodePrefs();
    this.minutes = new Segmented<Minutes>({
      options: HUNT_CODE_MINUTES.map((m) => ({ value: `${m}` as Minutes, label: `${m} min` })),
      value: prefs.minutes,
      label: 'Code open for',
      onChange: () => this.saveCodePrefs(),
    });
    byId('my-code-minutes').appendChild(this.minutes.el);
    this.maxHunters = new Segmented<MaxHunters>({
      options: HUNT_CODE_MAX_HUNTERS.map((n) => ({
        value: `${n}` as MaxHunters,
        label: n === 1 ? '1 hunter' : `${n} hunters`,
      })),
      value: prefs.max,
      label: 'Hunters at once',
      onChange: () => this.saveCodePrefs(),
    });
    byId('my-code-max').appendChild(this.maxHunters.el);
    const open = (): void => this.onMyCode(`${this.minutes.value}x${this.maxHunters.value}`);
    byId<HTMLButtonElement>('my-code-open').addEventListener('click', open);
    byId<HTMLButtonElement>('my-code-renew').addEventListener('click', open);
    byId<HTMLButtonElement>('my-code-off').addEventListener('click', () => this.onMyCode('off'));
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
      if (this.info?.myCode.code) this.onShareCode(this.info.myCode.code);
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
    this.renderMyCode(info.myCode);
    if (info.huntName) this.huntStatus.textContent = `Hunting ${info.huntName} — they ping on your map.`;
    show(this.huntClear, info.huntName !== null);
    this.renderGolden(info);
  }

  private renderMyCode(c: MyCodeInfo): void {
    const open = c.code !== '';
    this.myCode.textContent = open ? c.code : 'OFF';
    this.myCode.classList.toggle('off', !open);
    this.myCodeMeta.textContent = open
      ? `${c.hunters}/${c.maxHunters} hunting you · closes in ${formatLeft(c.secondsLeft)}`
      : 'Nobody can hunt you by code';
    show(this.codeClosed, !open);
    show(this.codeOpenRow, open);
  }

  private saveCodePrefs(): void {
    try {
      localStorage.setItem(
        CODE_PREFS_KEY,
        JSON.stringify({ minutes: this.minutes.value, max: this.maxHunters.value }),
      );
    } catch {
      // storage unavailable — the choice still applies now
    }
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
      // "[BOT] Officer Dozer" → name "Officer Dozer" + BOT / POLICE tags.
      const display = p.name.replace(/^\[BOT\]\s*/, '');
      const cop = p.isBot && /^Officer\b/.test(display);
      const btn = el('button', {
        class: 'golden-track',
        text: info.trackers > 0 ? 'Track' : 'Need tracker',
        attrs: {
          type: 'button',
          title: info.trackers > 0 ? `Track ${display}` : 'Pick up the golden tracker first',
        },
      });
      btn.disabled = info.trackers <= 0;
      btn.addEventListener('click', () => {
        this.onTrack(p.id);
        this.close();
      });
      const sub = el('span', { class: 'golden-sub' });
      if (p.isBot) sub.appendChild(el('span', { class: 'tag', text: 'BOT' }));
      if (cop) sub.appendChild(el('span', { class: 'tag cop', text: 'POLICE' }));
      if (!p.isBot) sub.appendChild(el('span', { text: 'Player' }));
      this.list.appendChild(
        el('li', { class: 'golden-row' }, [
          el('span', {
            class: `golden-avatar${cop ? ' cop' : p.isBot ? ' bot' : ''}`,
            text: (display.replace(/^Officer\s+/, '')[0] ?? '?').toUpperCase(),
            attrs: { 'aria-hidden': 'true' },
          }),
          el('span', { class: 'golden-who' }, [el('span', { class: 'golden-name', text: display }), sub]),
          btn,
        ]),
      );
    }
    if (rows.length === 0)
      this.list.appendChild(el('li', { class: 'golden-empty', text: 'No players found' }));
  }
}

function loadCodePrefs(): { minutes: Minutes; max: MaxHunters } {
  const fallback = { minutes: '15' as Minutes, max: '1' as MaxHunters };
  try {
    const v: unknown = JSON.parse(localStorage.getItem(CODE_PREFS_KEY) ?? 'null');
    if (!v || typeof v !== 'object') return fallback;
    const o = v as Record<string, unknown>;
    const minutes = HUNT_CODE_MINUTES.map(String).find((m) => m === o.minutes) as Minutes | undefined;
    const max = HUNT_CODE_MAX_HUNTERS.map(String).find((m) => m === o.max) as MaxHunters | undefined;
    return { minutes: minutes ?? fallback.minutes, max: max ?? fallback.max };
  } catch {
    return fallback;
  }
}
