/** Main menu: name input, Play, all-time/today leaderboard, controls. */
import { NAME_MAX, validateName, type LeaderboardPeriod } from '@street-arena/shared';
import { fetchLeaderboard, getStoredName } from '../net/api';
import { byId, clear, el, show } from './dom';

const NAME_HINTS: Record<string, string> = {
  too_short: 'At least 3 characters.',
  too_long: `At most ${NAME_MAX} characters.`,
  invalid_chars: 'Letters, numbers, spaces and _ only.',
  profanity: 'Please pick a different name.',
};

export class MainMenu {
  private readonly root = byId<HTMLDivElement>('menu');
  private readonly form = byId<HTMLFormElement>('play-form');
  private readonly nameInput = byId<HTMLInputElement>('name-input');
  private readonly playBtn = byId<HTMLButtonElement>('play-btn');
  private readonly error = byId<HTMLDivElement>('menu-error');
  private readonly board = byId<HTMLOListElement>('leaderboard-list');
  private readonly tabs = [...document.querySelectorAll<HTMLButtonElement>('[data-period]')];
  private period: LeaderboardPeriod = 'all';
  onPlay: (name: string) => void = () => {};
  onSettings: () => void = () => {};

  constructor() {
    this.nameInput.maxLength = NAME_MAX;
    this.nameInput.value = getStoredName();
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = validateName(this.nameInput.value);
      if (!v.ok) {
        this.setError(NAME_HINTS[v.error] ?? 'Invalid name.');
        return;
      }
      this.setError('');
      this.onPlay(v.name);
    });
    this.nameInput.addEventListener('input', () => this.setError(''));
    for (const tab of this.tabs) {
      tab.addEventListener('click', () => {
        const p = tab.dataset.period === 'today' ? 'today' : 'all';
        this.period = p;
        for (const t of this.tabs) t.classList.toggle('active', t === tab);
        void this.refreshLeaderboard();
      });
    }
    byId<HTMLButtonElement>('menu-settings-btn').addEventListener('click', () => this.onSettings());
  }

  show(message?: string): void {
    show(this.root, true);
    this.setBusy(false);
    this.setError(message ?? '');
    void this.refreshLeaderboard();
    window.setTimeout(() => this.nameInput.focus(), 50);
  }

  hide(): void {
    show(this.root, false);
  }

  setBusy(busy: boolean): void {
    this.playBtn.disabled = busy;
    this.nameInput.disabled = busy;
    this.playBtn.textContent = busy ? 'Joining…' : 'Play';
  }

  setError(msg: string): void {
    this.error.textContent = msg;
  }

  async refreshLeaderboard(): Promise<void> {
    clear(this.board);
    this.board.appendChild(el('li', { class: 'lb-empty', text: 'Loading…' }));
    try {
      const res = await fetchLeaderboard(this.period);
      clear(this.board);
      if (res.entries.length === 0) {
        this.board.appendChild(el('li', { class: 'lb-empty', text: 'No scores yet. Be the first!' }));
        return;
      }
      for (const e of res.entries) {
        this.board.appendChild(
          el('li', { class: 'lb-row' }, [
            el('span', { class: 'lb-rank', text: `${e.rank}` }),
            el('span', { class: 'lb-name', text: e.name }),
            el('span', { class: 'lb-kills', text: `${e.kills} K` }),
            el('span', { class: 'lb-score', text: `${e.score}` }),
          ]),
        );
      }
    } catch {
      clear(this.board);
      this.board.appendChild(el('li', { class: 'lb-empty', text: 'Leaderboard unavailable.' }));
    }
  }
}
