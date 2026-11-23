/**
 * Profile (account) screen — P, main menu footer, pause menu. Lifetime stats from the server
 * (GET /api/me), this match (live, from your player state), recent matches, and account actions:
 * rename, customise character, report, copy player id, sign out of this device.
 * Built with DOM APIs only (no innerHTML).
 */
import { WEAPONS, isWeaponId, type MeResponse } from '@street-arena/shared';
import { ApiError, fetchMe, getStoredToken } from '../net/api';
import type { PlayerView } from '../net/stateTypes';
import { Segmented } from './components/segmented';
import { byId, clear, el, show } from './dom';
import { toast } from './share';

type Tab = 'overview' | 'match' | 'history' | 'account';

export interface ProfileEnv {
  /** Your live player state while in a match, else null. */
  me(): PlayerView | null;
  /** Portrait of your current look. */
  portrait(): HTMLCanvasElement;
  rename(name: string): Promise<void>;
  customize(): void;
  report(): void;
  signOut(): void;
}

const weaponName = (id: string | null | undefined): string =>
  id && isWeaponId(id) ? WEAPONS[id].displayName : '—';

function since(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function stat(label: string, value: string): HTMLElement {
  return el('div', { class: 'stat-card' }, [
    el('div', { class: 'v', text: value }),
    el('div', { class: 'k', text: label }),
  ]);
}

export class ProfilePanel {
  private readonly root = byId<HTMLDivElement>('profile-panel');
  private readonly body = byId<HTMLDivElement>('profile-body');
  private readonly tabs: Segmented<Tab>;
  private data: MeResponse | null = null;
  private error = '';
  private liveTimer = 0;
  onToggle: (open: boolean) => void = () => {};

  constructor(private readonly env: ProfileEnv) {
    this.tabs = new Segmented<Tab>({
      options: [
        { value: 'overview', label: 'Overview' },
        { value: 'match', label: 'This match' },
        { value: 'history', label: 'History' },
        { value: 'account', label: 'Account' },
      ],
      value: 'overview',
      label: 'Profile',
      onChange: () => this.render(),
    });
    byId('profile-tabs').replaceWith(this.tabs.el);
    this.tabs.el.id = 'profile-tabs';
    byId<HTMLButtonElement>('profile-close').addEventListener('click', () => this.close());
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      }
      e.stopPropagation(); // typing a name never moves your player
    });
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(tab?: Tab): void {
    this.tabs.value = tab ?? (this.env.me() ? 'match' : 'overview');
    show(this.root, true);
    this.onToggle(true);
    this.render();
    void this.load();
    // "This match" stays live while open.
    window.clearInterval(this.liveTimer);
    this.liveTimer = window.setInterval(() => {
      if (this.tabs.value === 'match') this.render();
    }, 500);
  }

  close(): void {
    if (!this.isOpen) return;
    window.clearInterval(this.liveTimer);
    show(this.root, false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.onToggle(false);
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  private async load(): Promise<void> {
    if (!getStoredToken()) {
      this.data = null;
      this.error = 'Play a match to create your account — your stats appear here.';
      this.render();
      return;
    }
    try {
      this.data = await fetchMe();
      this.error = '';
    } catch (err) {
      this.error =
        err instanceof ApiError && err.status === 0
          ? "You're offline — stats load when the connection is back."
          : 'Could not load your profile.';
    }
    this.render();
  }

  private renderHead(): void {
    const d = this.data;
    const me = this.env.me();
    byId('profile-name').textContent = d?.name ?? me?.name ?? 'Guest';
    byId('profile-meta').textContent = d
      ? `Player since ${since(d.createdAt)} · last seen ${since(d.lastSeenAt)}`
      : this.error;
    const badges = byId('profile-badges');
    clear(badges);
    if (d) {
      badges.appendChild(el('span', { class: 'badge', text: `Rank #${d.rank} of ${d.players}` }));
      badges.appendChild(el('span', { class: 'badge', text: 'Age verified' }));
      if (d.favoriteWeapon)
        badges.appendChild(
          el('span', { class: 'badge', text: `Favourite: ${weaponName(d.favoriteWeapon)}` }),
        );
    }
    if (me) badges.appendChild(el('span', { class: 'badge', text: 'In a match' }));
    const portrait = byId('profile-portrait');
    clear(portrait);
    portrait.appendChild(this.env.portrait());
  }

  private render(): void {
    if (!this.isOpen) return;
    if (this.tabs.value !== 'match' || this.body.childElementCount === 0) this.renderHead();
    clear(this.body);
    switch (this.tabs.value) {
      case 'overview':
        return this.renderOverview();
      case 'match':
        return this.renderMatch();
      case 'history':
        return this.renderHistory();
      case 'account':
        return this.renderAccount();
    }
  }

  private renderOverview(): void {
    const d = this.data;
    if (!d) {
      this.body.appendChild(el('p', { class: 'dialog-note', text: this.error || 'Loading…' }));
      return;
    }
    const kd = d.totalDeaths > 0 ? (d.totalKills / d.totalDeaths).toFixed(2) : `${d.totalKills}`;
    this.body.appendChild(
      el('div', { class: 'stat-grid' }, [
        stat('Best score', `${d.bestScore}`),
        stat('Kills', `${d.totalKills}`),
        stat('Deaths', `${d.totalDeaths}`),
        stat('K / D', kd),
        stat('Coins collected', `${d.totalCoins}`),
        stat('Matches', `${d.matches}`),
        stat('Rank', `#${d.rank}`),
        stat('Favourite weapon', weaponName(d.favoriteWeapon)),
      ]),
    );
  }

  private renderMatch(): void {
    const me = this.env.me();
    if (!me) {
      this.body.appendChild(
        el('p', {
          class: 'dialog-note',
          text: 'Join a match to see your live points, health, armour and weapons here.',
        }),
      );
      return;
    }
    const pct = (v: number): string => `${Math.max(0, Math.min(100, v))}%`;
    const bar = (cls: string, v: number): HTMLElement => {
      const i = el('i');
      i.style.width = pct(v);
      return el('div', { class: `bar ${cls}` }, [i]);
    };
    this.body.appendChild(
      el('div', { class: 'stat-grid' }, [
        stat('Points', `${me.points}`),
        stat('Kills', `${me.kills}`),
        stat('Deaths', `${me.deaths}`),
        stat('Grenades', `${me.grenades}`),
        stat('Golden trackers', `${me.trackers}`),
        stat('Status', me.alive ? 'Alive' : `Respawn in ${Math.ceil(me.respawnIn)}s`),
      ]),
    );
    this.body.appendChild(
      el('div', { class: 'stat-grid' }, [
        el('div', { class: 'stat-card' }, [
          el('div', { class: 'k', text: `Health ${Math.round(me.hp)}` }),
          bar('', me.hp),
        ]),
        el('div', { class: 'stat-card' }, [
          el('div', { class: 'k', text: `Armour ${Math.round(me.armor)}` }),
          bar('armor', (me.armor / 50) * 100),
        ]),
      ]),
    );
    const gunAmmo = me.gunWeapon ? `${me.gunMag} / ${me.gunReserve}` : '';
    this.body.appendChild(
      el('ul', { class: 'kit-list' }, [
        el('li', {}, [el('span', { text: 'In hand' }), el('span', { text: weaponName(me.weapon) })]),
        el('li', {}, [el('span', { text: 'Melee slot' }), el('span', { text: weaponName(me.meleeWeapon) })]),
        el('li', {}, [
          el('span', { text: 'Gun slot' }),
          el('span', { text: me.gunWeapon ? `${weaponName(me.gunWeapon)} · ${gunAmmo}` : '—' }),
        ]),
      ]),
    );
  }

  private renderHistory(): void {
    const d = this.data;
    if (!d || d.recent.length === 0) {
      this.body.appendChild(
        el('p', { class: 'dialog-note', text: d ? 'No matches yet.' : this.error || 'Loading…' }),
      );
      return;
    }
    this.body.appendChild(
      el(
        'ul',
        { class: 'history-list' },
        d.recent.map((r) =>
          el('li', {}, [
            el('span', {
              text: new Date(r.startedAt).toLocaleString(undefined, {
                dateStyle: 'medium',
                timeStyle: 'short',
              }),
            }),
            el('span', { class: 'muted', text: `${r.peakScore} pts · ${r.kills} K / ${r.deaths} D` }),
          ]),
        ),
      ),
    );
  }

  private renderAccount(): void {
    const input = el('input', {
      class: 'ui-input',
      attrs: { type: 'text', maxlength: '16', placeholder: 'New name', spellcheck: 'false' },
    }) as HTMLInputElement;
    input.value = this.data?.name ?? '';
    const save = el('button', { class: 'btn primary', text: 'Rename', attrs: { type: 'button' } });
    save.addEventListener('click', () => {
      const name = input.value.trim();
      if (!name || name === this.data?.name) return;
      save.setAttribute('disabled', '');
      void this.env
        .rename(name)
        .then(async () => {
          toast(`You're now ${name}${this.env.me() ? ' (from your next match)' : ''}`);
          await this.load();
        })
        .catch((err: unknown) => toast(err instanceof Error ? err.message : 'Could not rename.'))
        .finally(() => save.removeAttribute('disabled'));
    });
    const action = (label: string, fn: () => void, cls = 'btn'): HTMLElement => {
      const b = el('button', { class: cls, text: label, attrs: { type: 'button' } });
      b.addEventListener('click', fn);
      return b;
    };
    this.body.appendChild(el('span', { class: 'option-label', text: 'Display name' }));
    this.body.appendChild(el('div', { class: 'rename-row' }, [input, save]));
    this.body.appendChild(el('span', { class: 'option-label', text: 'Actions' }));
    this.body.appendChild(
      el('div', { class: 'action-list' }, [
        action('Customise character', () => {
          this.close();
          this.env.customize();
        }),
        action('Report a problem', () => {
          this.close();
          this.env.report();
        }),
        action('Copy player ID', () => {
          const id = this.data?.playerId;
          if (!id) return;
          void navigator.clipboard
            .writeText(id)
            .then(() => toast('Player ID copied'))
            .catch(() => toast(id, 6000));
        }),
        action(
          'Sign out of this device',
          () => {
            if (!window.confirm('Sign out? Your stats stay on your account, but this device forgets it.'))
              return;
            this.close();
            this.env.signOut();
          },
          'btn danger',
        ),
      ]),
    );
    if (this.data)
      this.body.appendChild(el('p', { class: 'dialog-note', text: `Player ID ${this.data.playerId}` }));
  }
}
