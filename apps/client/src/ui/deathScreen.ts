/** Death screen: "Eliminated by <name> with <weapon>", points lost, respawn countdown. */
import { WEAPONS, isWeaponId, type KillEvent } from '@street-arena/shared';
import { byId, show } from './dom';

export class DeathScreen {
  private readonly root = byId<HTMLDivElement>('death-screen');
  private readonly by = byId<HTMLSpanElement>('death-killer');
  private readonly weapon = byId<HTMLSpanElement>('death-weapon');
  private readonly lost = byId<HTMLDivElement>('death-points');
  private readonly countdown = byId<HTMLDivElement>('death-countdown');
  private visible = false;

  showFor(e: KillEvent): void {
    this.by.textContent = e.killerName;
    this.weapon.textContent = isWeaponId(e.weapon) ? WEAPONS[e.weapon].displayName : e.weapon;
    this.lost.textContent = e.pointsLost > 0 ? `−${e.pointsLost} points dropped` : 'No points lost';
    this.visible = true;
    show(this.root, true);
  }

  update(respawnIn: number): void {
    if (!this.visible) return;
    const s = Math.max(0, Math.ceil(respawnIn));
    this.countdown.textContent = s > 0 ? `Respawning in ${s}…` : 'Respawning…';
  }

  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    show(this.root, false);
  }
}
