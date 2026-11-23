/** In-game HUD: HP/armor, weapon + ammo, points, kill feed, live top-5, ping, scoreboard. */
import {
  MAX_ARMOR,
  MAX_HP,
  WEAPONS,
  clockLabel,
  isWeaponId,
  nightAmount,
  type KillEvent,
} from '@street-arena/shared';
import { StealthLevel, type PlayerView, type ScoreRow } from '../net/stateTypes';
import { byId, clear, el, show } from './dom';

const FEED_TTL_MS = 6000;
const FEED_MAX = 5;

export class Hud {
  private readonly root = byId<HTMLDivElement>('hud');
  private readonly hpFill = byId<HTMLDivElement>('hp-fill');
  private readonly hpText = byId<HTMLSpanElement>('hp-text');
  private readonly armorFill = byId<HTMLDivElement>('armor-fill');
  private readonly armorText = byId<HTMLSpanElement>('armor-text');
  private readonly weaponName = byId<HTMLDivElement>('weapon-name');
  private readonly weaponAmmo = byId<HTMLDivElement>('weapon-ammo');
  private readonly points = byId<HTMLDivElement>('points-value');
  private readonly feed = byId<HTMLDivElement>('killfeed');
  private readonly top5 = byId<HTMLOListElement>('top5-list');
  private readonly ping = byId<HTMLDivElement>('ping');
  private readonly hint = byId<HTMLDivElement>('pickup-hint');
  private readonly scoreboard = byId<HTMLDivElement>('scoreboard');
  private readonly scoreboardBody = byId<HTMLTableSectionElement>('scoreboard-body');
  private readonly damageVignette = byId<HTMLDivElement>('damage-vignette');
  private readonly staminaFill = byId<HTMLDivElement>('stamina-fill');
  private readonly loadout = byId<HTMLDivElement>('loadout');
  private readonly grenadeCount = byId<HTMLDivElement>('grenade-count');
  private readonly barrierStatus = byId<HTMLDivElement>('barrier-status');
  private lastLoadoutKey = '';
  private readonly reloadTrack = byId<HTMLDivElement>('reload-track');
  private readonly reloadFill = byId<HTMLDivElement>('reload-fill');
  private reloadStart = 0;
  private reloadDuration = 0;
  private lastTop5Key = '';
  private lastPoints = -1;
  private feedEntries: { node: HTMLDivElement; at: number }[] = [];
  private scoreboardVisible = false;
  private readonly stealthBadge = byId<HTMLDivElement>('stealth-badge');
  private lastStealthKey = '';
  private readonly clock = byId<HTMLDivElement>('clock');
  private lastClock = '';

  setVisible(v: boolean): void {
    show(this.root, v);
    if (!v) this.setScoreboard(false);
  }

  updateLocal(p: PlayerView): void {
    const hp = Math.max(0, p.hp);
    this.hpFill.style.width = `${(hp / MAX_HP) * 100}%`;
    this.hpFill.classList.toggle('low', hp <= 25);
    this.hpText.textContent = `${hp}`;
    this.armorFill.style.width = `${(p.armor / MAX_ARMOR) * 100}%`;
    this.armorText.textContent = `${p.armor}`;

    const wid = isWeaponId(p.weapon) ? p.weapon : 'fists';
    const def = WEAPONS[wid];
    this.weaponName.textContent = def.displayName;
    if (def.kind === 'hitscan' && p.reloading) {
      if (this.reloadDuration === 0) {
        this.reloadStart = performance.now();
        this.reloadDuration = def.reloadTime * 1000;
      }
      const k = Math.min(1, (performance.now() - this.reloadStart) / this.reloadDuration);
      this.reloadFill.style.width = `${Math.round(k * 100)}%`;
      show(this.reloadTrack, true);
    } else if (this.reloadDuration !== 0) {
      this.reloadDuration = 0;
      show(this.reloadTrack, false);
    }
    if (def.kind === 'hitscan') {
      this.weaponAmmo.textContent = p.reloading ? 'Reloading…' : `${p.mag} / ${p.reserve}`;
      this.weaponAmmo.classList.toggle('empty', p.mag === 0 && !p.reloading);
    } else if (p.durability >= 0) {
      this.weaponAmmo.textContent = `${p.durability} swings`;
      this.weaponAmmo.classList.toggle('empty', p.durability <= 2);
    } else {
      this.weaponAmmo.textContent = '∞';
      this.weaponAmmo.classList.remove('empty');
    }

    this.updateLoadout(p);

    if (p.points !== this.lastPoints) {
      if (this.lastPoints >= 0 && p.points > this.lastPoints) {
        this.points.classList.remove('bump');
        void this.points.offsetWidth; // restart animation
        this.points.classList.add('bump');
      }
      this.points.textContent = `${p.points}`;
      this.lastPoints = p.points;
    }
  }

  updatePlayers(players: ScoreRow[], localId: string): void {
    const sorted = [...players].sort((a, b) => b.points - a.points || b.kills - a.kills);
    const top = sorted.slice(0, 5);
    const key = top.map((p) => `${p.id}:${p.points}:${p.name}`).join('|') + `#${localId}`;
    if (key !== this.lastTop5Key) {
      this.lastTop5Key = key;
      clear(this.top5);
      top.forEach((p, i) => {
        this.top5.appendChild(
          el('li', { class: p.id === localId ? 'me' : '' }, [
            el('span', { class: 't5-rank', text: `${i + 1}` }),
            el('span', { class: 't5-name', text: p.name }),
            el('span', { class: 't5-points', text: `${p.points}` }),
          ]),
        );
      });
      const myRank = sorted.findIndex((p) => p.id === localId);
      if (myRank >= 5) {
        const me = sorted[myRank];
        if (me) {
          this.top5.appendChild(
            el('li', { class: 'me separated' }, [
              el('span', { class: 't5-rank', text: `${myRank + 1}` }),
              el('span', { class: 't5-name', text: me.name }),
              el('span', { class: 't5-points', text: `${me.points}` }),
            ]),
          );
        }
      }
    }
    if (this.scoreboardVisible) this.renderScoreboard(sorted, localId);
  }

  private renderScoreboard(sorted: ScoreRow[], localId: string): void {
    clear(this.scoreboardBody);
    sorted.forEach((p, i) => {
      const row = el('tr', { class: p.id === localId ? 'me' : '' }, [
        el('td', { text: `${i + 1}` }),
        el('td', { text: p.name }),
        el('td', { text: `${p.points}` }),
        el('td', { text: `${p.kills}` }),
        el('td', { text: `${p.deaths}` }),
      ]);
      this.scoreboardBody.appendChild(row);
    });
  }

  /** In-game time of day (shared by everyone), with a sun / moon mark. */
  setClock(dayTime: number): void {
    const label = clockLabel(dayTime);
    if (label === this.lastClock) return;
    this.lastClock = label;
    const night = nightAmount(dayTime) > 0.5;
    this.clock.textContent = `${night ? '☾' : '☀'} ${label}`;
    this.clock.classList.toggle('night', night);
  }

  /** "Hidden" / "Sneaking" / "In a dumpster" badge (what the server says about you). */
  setStealth(level: number, hideLeft: number, alive: boolean): void {
    const key = alive ? `${level}:${hideLeft}` : 'dead';
    if (key === this.lastStealthKey) return;
    this.lastStealthKey = key;
    let title = '';
    let sub = '';
    let cls = '';
    if (alive && level === StealthLevel.Dumpster) {
      title = 'IN A DUMPSTER';
      sub = `Nobody can see you · ${hideLeft}s`;
      cls = 'dumpster';
    } else if (alive && level === StealthLevel.Hedge) {
      title = 'HIDDEN';
      sub = 'Crouch or keep still to stay unseen';
      cls = 'hedge';
    } else if (alive && level === StealthLevel.Sneaking) {
      title = 'SNEAKING';
      sub = 'Off the radar';
      cls = 'sneak';
    }
    this.stealthBadge.className = `stealth-badge ${cls}`;
    clear(this.stealthBadge);
    if (title) {
      this.stealthBadge.appendChild(el('span', { class: 'sb-title', text: title }));
      this.stealthBadge.appendChild(el('span', { class: 'sb-sub', text: sub }));
    }
    show(this.stealthBadge, title !== '');
  }

  setScoreboard(visible: boolean): void {
    this.scoreboardVisible = visible;
    show(this.scoreboard, visible);
  }

  /** Fists / melee / gun strip with the active slot highlighted, plus the grenade count. */
  private updateLoadout(p: PlayerView): void {
    const name = (id: string): string => (isWeaponId(id) ? WEAPONS[id].displayName : '—');
    const slots: { key: string; slot: string; label: string; empty: boolean }[] = [
      { key: '1', slot: 'fists', label: 'Fists', empty: false },
      {
        key: '2',
        slot: 'melee',
        label: p.meleeWeapon ? name(p.meleeWeapon) : 'Melee',
        empty: !p.meleeWeapon,
      },
      {
        key: '3',
        slot: 'gun',
        label: p.gunWeapon ? `${name(p.gunWeapon)} ${p.gunMag}/${p.gunReserve}` : 'Gun',
        empty: !p.gunWeapon,
      },
    ];
    const key = `${p.slot}|${slots.map((s) => s.label).join('|')}|${p.grenades}`;
    if (key === this.lastLoadoutKey) return;
    this.lastLoadoutKey = key;
    clear(this.loadout);
    for (const s of slots) {
      const cls = `loadout-slot${s.slot === p.slot ? ' active' : ''}${s.empty ? ' empty' : ''}`;
      this.loadout.appendChild(
        el('span', { class: cls }, [
          el('span', { class: 'loadout-key', text: s.key }),
          el('span', { text: s.label }),
        ]),
      );
    }
    this.grenadeCount.textContent = p.grenades > 0 ? `Grenades ×${p.grenades}` : '';
  }

  /** Shield wall cooldown under the weapon panel. */
  setBarrier(cooldown: number, alive: boolean): void {
    const text = !alive ? '' : cooldown > 0 ? `Shield wall ${cooldown}s` : 'Shield wall ready';
    if (this.barrierStatus.textContent === text) return;
    this.barrierStatus.textContent = text;
    this.barrierStatus.classList.toggle('ready', cooldown === 0);
  }

  setStamina(value: number): void {
    this.staminaFill.style.width = `${Math.max(0, Math.min(100, value))}%`;
    this.staminaFill.classList.toggle('empty', value < 30);
  }

  setPing(ms: number | null): void {
    if (ms === null) {
      this.ping.textContent = '— ms';
      this.ping.className = 'ping';
      return;
    }
    const v = Math.round(ms);
    this.ping.textContent = `${v} ms`;
    this.ping.className = `ping ${v < 80 ? 'good' : v < 150 ? 'ok' : 'bad'}`;
  }

  setPickupHint(text: string | null): void {
    this.hint.textContent = text ?? '';
    show(this.hint, text !== null);
  }

  addKill(e: KillEvent, localId: string): void {
    const weapon = isWeaponId(e.weapon) ? WEAPONS[e.weapon].displayName : e.weapon;
    const self = e.killerId === e.victimId;
    const node = el(
      'div',
      { class: `feed-row${e.killerId === localId || e.victimId === localId ? ' mine' : ''}` },
      [
        self ? null : el('span', { class: 'feed-killer', text: e.killerName }),
        el('span', { class: 'feed-weapon', text: self ? 'eliminated' : `[${weapon}]` }),
        el('span', { class: 'feed-victim', text: e.victimName }),
      ],
    );
    this.feed.prepend(node);
    this.feedEntries.unshift({ node, at: performance.now() });
    while (this.feedEntries.length > FEED_MAX) this.feedEntries.pop()?.node.remove();
  }

  damageFlash(): void {
    this.damageVignette.classList.remove('active');
    void this.damageVignette.offsetWidth;
    this.damageVignette.classList.add('active');
  }

  tick(now: number): void {
    this.feedEntries = this.feedEntries.filter((f) => {
      if (now - f.at > FEED_TTL_MS) {
        f.node.remove();
        return false;
      }
      if (now - f.at > FEED_TTL_MS - 600) f.node.classList.add('fading');
      return true;
    });
  }

  reset(): void {
    clear(this.feed);
    this.feedEntries = [];
    this.lastTop5Key = '';
    this.lastPoints = -1;
    this.lastLoadoutKey = '';
    this.lastStealthKey = '';
  }
}
