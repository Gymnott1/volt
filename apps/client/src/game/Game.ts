/**
 * Client game session: sends inputs at 20 Hz, predicts the local player, interpolates others,
 * renders the world and drives the HUD. It never decides game outcomes — the server does.
 */
import * as THREE from 'three';
import {
  ClientMsg,
  INTERPOLATION_DELAY_MS,
  INPUT_SEND_RATE,
  ITEM_PICKUP_RADIUS,
  PLAYER_RADIUS,
  ServerMsg,
  TICK_MS,
  WEAPONS,
  angleDiff,
  angleFromDir,
  hedgeAt,
  MAX_ARMOR,
  MAX_HP,
  dumpsterNear,
  isCrouching,
  isWeaponId,
  slotOf,
  type HitEvent,
  type InputMessage,
  type KickedEvent,
  type KillEvent,
  type PickupEvent,
  type GrabEvent,
  GRAB_CONE,
  GRAB_RANGE,
  type ReloadEvent,
  type ThrowEvent,
  type HuntEvent,
  type HuntPingEvent,
  type Vec2,
  type YouEvent,
  findPath,
  type ExplosionEvent,
  type ShotEvent,
  type SwingEvent,
} from '@street-arena/shared';
import type { AudioEngine } from '../audio/audio';
import { DeathScreen } from '../ui/deathScreen';
import { Feedback } from './feedback';
import type { InputController, InputDevice } from '../input/input';
import { promptFor } from '../input/bindings';
import { ActionTips } from '../ui/actionTips';
import { byId, show } from '../ui/dom';
import { toast } from '../ui/share';
import type { TargetsInfo } from '../ui/targetsPanel';
import { RouteRenderer } from '../render/route';
import { Minimap, type MinimapPlayer } from '../ui/minimap';
import { reconnectArena, type ArenaRoom } from '../net/connection';
import { NetMonitor } from '../net/netMonitor';
import type { NetStatusUi } from '../ui/netPanel';
import { SnapshotBuffer } from '../net/interpolation';
import { Predictor } from '../net/prediction';
import { moverFromView, StealthLevel, type PlayerView, type ScoreRow } from '../net/stateTypes';
import type { ModelLibrary } from '../render/assets';
import { cameraRelative, FollowCamera, type CameraMode } from '../render/camera';
import { BarrierRenderer } from '../render/barriers';
import { CharacterView } from '../render/character';
import type { DayNightLighting } from '../render/dayNight';
import { CoinRenderer } from '../render/coins';
import { CharacterShadows } from '../render/contactShadows';
import { setDistrictColor } from '../render/mapBuilder';
import { applyTheme, DEFAULT_THEME, THEME_DEFS, themeOf, type ThemeId } from '../ui/themes';
import { updateCutaway } from '../render/cutaway';
import { Effects } from '../render/effects';
import { GrenadeRenderer } from '../render/grenades';
import { ItemRenderer } from '../render/items';
import type { SceneContext } from '../render/scene';
import type { Hud } from '../ui/hud';
import type { NameTags } from '../ui/nameTags';

const STEP_MS = 1000 / INPUT_SEND_RATE;
const RECONNECT_WINDOW_MS = 18_000;
const RECONNECT_RETRY_MS = 1500;
/** Close codes for a deliberate leave (Colyseus) and a server kick (ArenaRoom). */
const CLOSE_CONSENTED = 4000;
const CLOSE_KICKED = 4001;
const MAX_STEPS_PER_FRAME = 4;
/** Assumed server-side holding time (queue wait + patch interval) subtracted from ack RTT. */
const SERVER_HOLD_MS = TICK_MS / 2;
const MAX_PING_SAMPLE_MS = 1500;
/** Remote characters further away than this skip the shadow pass (draw-call budget). */
const SHADOW_CASTER_RANGE = 16;
/** Scope fields of view (degrees). */
const SNIPER_FOV = 14;
const RIFLE_FOV = 26;

interface RemoteEntity {
  view: CharacterView;
  buffer: SnapshotBuffer;
  lastX: number;
  lastZ: number;
}

export interface GameCallbacks {
  onExit: (reason: string | null) => void;
}

export class Game {
  private readonly cameraRig: FollowCamera;
  private readonly predictor = new Predictor();
  private readonly remotes = new Map<string, RemoteEntity>();
  private local: CharacterView | null = null;
  private seq = 0;
  private acc = 0;
  private lastFrame = 0;
  private rafId = 0;
  private running = false;
  private readonly sentAt = new Map<number, number>();
  private lastAck = 0;
  private aim = 0;
  private readonly raycaster = new THREE.Raycaster();
  private readonly aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.9);
  private readonly aimPoint = new THREE.Vector3();
  private readonly ndc = new THREE.Vector2();
  private kickReason: string | null = null;
  private reconnecting = false;
  private localRender = { x: 0, z: 0 };
  private aimDist = 0;
  private device: InputDevice = 'kbm';
  private readonly minimap = new Minimap();
  private readonly tips = new ActionTips();
  private readonly net = new NetMonitor();
  private lastNetUi = 0;
  // Targets: own code, pending requests (sent once with the next input), hunt pings, gold route.
  /** Own hunt code as last reported by the server (closed = ''). */
  private myCode = { code: '', closesAt: 0, maxHunters: 0, hunters: 0 };
  private pendingMyCode = '';
  private pendingHunt = '';
  private pendingTrack = '';
  private huntPing: (HuntPingEvent & { at: number }) | null = null;
  private route: Vec2[] = [];
  private routeAt = 0;
  private readonly routeView = new RouteRenderer();
  /** Set by main: receives targets info for the Targets panel (twice a second). */
  onTargetsInfo: (info: TargetsInfo) => void = () => {};
  /** Set by main: hunt / tracker news for the Targets panel. */
  onHuntMessage: (text: string) => void = () => {};
  private lighting: DayNightLighting | null = null;
  private startedAt = 0;
  private prevSprint = false;
  private prevCrouch = false;
  private localSprinting = false;
  private localCrouching = false;
  private readonly coins = new CoinRenderer();
  private readonly items: ItemRenderer;
  private readonly effects = new Effects();
  private readonly grenades: GrenadeRenderer;
  private readonly barriers = new BarrierRenderer();
  /** Server time at the last patch, and when it arrived (for grenade arcs). */
  private serverTimeAtPatch = 0;
  private patchAt = 0;
  private readonly world = new THREE.Group();
  private readonly charShadows = new CharacterShadows();
  /** Current district theme ('' until the first state arrives). */
  private theme = '';
  /** Looking through a scope: the camera mode / view to go back to. */
  private scope: { mode: CameraMode; view: ReturnType<FollowCamera['saveView']> } | null = null;
  private readonly death = new DeathScreen();
  private readonly feedback: Feedback;
  /** Local estimate of the attack cooldown, only used to predict our own attack animation. */
  private localNextAttack = 0;
  private localCombo = 0;
  private localLastMelee = 0;

  constructor(
    private readonly ctx: SceneContext,
    private readonly models: ModelLibrary,
    private room: ArenaRoom,
    private readonly input: InputController,
    private readonly hud: Hud,
    private readonly tags: NameTags,
    private readonly audio: AudioEngine,
    private readonly netUi: NetStatusUi,
    private readonly callbacks: GameCallbacks,
  ) {
    this.cameraRig = new FollowCamera(ctx.camera);
    this.items = new ItemRenderer(models);
    this.grenades = new GrenadeRenderer(models);
    this.world.add(
      this.routeView.group,
      this.coins.group,
      this.items.group,
      this.effects.group,
      this.grenades.group,
      this.barriers.group,
      this.charShadows.mesh,
    );
    this.feedback = new Feedback({
      localId: () => this.localId,
      character: (id) => (id === this.localId ? (this.local ?? undefined) : this.remotes.get(id)?.view),
      position: (id) => this.renderedPosition(id),
      listener: () => this.localRender,
      effects: this.effects,
      hud: this.hud,
      camera: this.cameraRig,
      death: this.death,
      audio: this.audio,
    });
  }

  /** Where a player is currently drawn (predicted for us, interpolated for others). */
  private renderedPosition(id: string): { x: number; z: number } | undefined {
    if (id === this.localId) return this.localRender;
    const r = this.remotes.get(id);
    if (r) return { x: r.lastX, z: r.lastZ };
    const p = this.room.state.players.get(id);
    return p ? { x: p.x, z: p.z } : undefined;
  }

  /** Small (phone) screens start a little more zoomed out. */
  private readonly fitCamera = (): void => {
    this.cameraRig.setBaseDistance(window.innerHeight < 500 ? 15.5 : 14);
    this.cameraRig.setMode(this.cameraRig.mode); // keep the mode's field of view after a resize
  };

  /** Top-down / over-the-shoulder / first person. */
  setCameraMode(mode: CameraMode): void {
    if (mode !== this.cameraRig.mode) this.tips.markUsed('cameraMode');
    this.cameraRig.setMode(mode);
    this.input.lookMode = mode !== 'top';
    if (mode === 'top' && document.pointerLockElement) document.exitPointerLock();
    show(byId('crosshair'), mode !== 'top');
    document.body.classList.toggle('look-mode', mode !== 'top');
  }

  get cameraMode(): CameraMode {
    return this.cameraRig.mode;
  }

  /** Aerial image of the district for the minimap (rendered once from the 3D scene). */
  setMapImage(image: HTMLCanvasElement): void {
    this.minimap.setAerial(image);
  }

  /** Day / night lighting, driven by the server's time of day. */
  setLighting(lighting: DayNightLighting): void {
    this.lighting = lighting;
  }

  /** The controls panel was opened (retires the "All controls" prompt). */
  noteHelpOpened(): void {
    this.tips.markUsed('help');
  }

  /** Applies settings that can change mid-game. */
  setCameraShake(enabled: boolean): void {
    this.cameraRig.shakeEnabled = enabled;
  }

  /** Id of the match (for invite links). */
  get roomId(): string {
    return this.room.roomId;
  }

  get localId(): string {
    return this.room.sessionId;
  }

  /** Registers state / event handlers on a room (the first join, and again after a reconnect). */
  private bindRoom(room: ArenaRoom): void {
    this.room = room;
    room.onStateChange(() => {
      if (room === this.room) this.onPatch();
    });
    room.onMessage(ServerMsg.Kicked, (m: KickedEvent) => {
      this.kickReason = m.reason;
    });
    room.onMessage(ServerMsg.Pickup, (e: PickupEvent) => this.feedback.onPickup(e));
    room.onMessage(ServerMsg.Grab, (e: GrabEvent) => {
      const roster = this.room.state.roster;
      const name = (id: string): string => roster.get(id)?.name ?? 'Someone';
      const weapon = isWeaponId(e.weapon) ? WEAPONS[e.weapon].displayName : 'weapon';
      if (e.byId === this.localId) {
        toast(`You grabbed ${name(e.fromId)}'s ${weapon}`);
        this.audio.play('pickup');
      } else if (e.fromId === this.localId) {
        toast(`⚠ ${name(e.byId)} grabbed your ${weapon}!`);
        this.audio.play('impact');
      }
      this.effects.burst(e.x, 1.1, e.z, 0xffc83d, 10, 2.5, 0.3);
    });
    room.onMessage(ServerMsg.Hit, (e: HitEvent) => this.feedback.onHit(e));
    room.onMessage(ServerMsg.Kill, (e: KillEvent) => this.feedback.onKill(e));
    room.onMessage(ServerMsg.Shot, (e: ShotEvent) => this.feedback.onShot(e));
    room.onMessage(ServerMsg.Swing, (e: SwingEvent) => this.feedback.onSwing(e));
    room.onMessage(ServerMsg.Reload, (e: ReloadEvent) => this.feedback.onReload(e));
    room.onMessage(ServerMsg.Throw, (e: ThrowEvent) => this.feedback.onThrow(e));
    room.onMessage(ServerMsg.Explosion, (e: ExplosionEvent) => this.feedback.onExplosion(e));
    room.onMessage(ServerMsg.You, (e: YouEvent) => {
      const opened = e.code !== '' && e.code !== this.myCode.code;
      this.myCode = {
        code: e.code,
        closesAt: performance.now() + e.expiresIn * 1000,
        maxHunters: e.maxHunters,
        hunters: e.hunters,
      };
      if (opened) toast(`Your code ${e.code} is open for ${Math.round(e.expiresIn / 60)} min`);
    });
    room.onMessage(ServerMsg.Hunt, (e: HuntEvent) => this.onHunt(e));
    room.onMessage(ServerMsg.HuntPing, (e: HuntPingEvent) => {
      this.huntPing = { ...e, at: performance.now() };
    });
    room.onMessage('*', () => {
      // Unknown event types are ignored.
    });
    room.onLeave((code) => {
      if (room !== this.room || !this.running) return;
      // Dropped (not a deliberate leave or a kick): try to get back into the same match.
      const deliberate = code === 1000 || code === CLOSE_CONSENTED || code === CLOSE_KICKED;
      if (this.kickReason === null && !deliberate) {
        void this.reconnect(room.reconnectionToken);
        return;
      }
      const reason = this.kickReason !== null ? 'You were disconnected by the server.' : null;
      this.stop();
      this.callbacks.onExit(reason);
    });
  }

  /** Hunt / tracker news → toast + Targets panel message. */
  private onHunt(e: HuntEvent): void {
    const name = e.name ?? 'someone';
    const text: Record<HuntEvent['kind'], string> = {
      set: `Hunting ${name} — they ping on your map`,
      not_found: 'No open code like that in this match',
      full: `${name} already has as many hunters as they allow`,
      code_closed: `${name} closed their code — hunt over`,
      code_expired: 'Your code closed — nobody can hunt you by code now',
      cleared: 'Hunt ended',
      hunted: `⚠ ${name} is hunting you!`,
      bounty: `Bounty! +${e.points ?? 0} for taking out ${name}`,
      tracking: `Golden tracker on ${name} — follow the gold route`,
      tracked: `⚠ ${name} used a golden tracker on you`,
    };
    toast(text[e.kind]);
    if (e.kind === 'cleared' || e.kind === 'bounty' || e.kind === 'code_closed') this.huntPing = null;
    if (e.kind === 'hunted' || e.kind === 'tracked') this.audio.play('impact');
    else if (e.kind === 'bounty') this.audio.play('kill_confirm');
    else this.audio.play('pickup');
    this.onHuntMessage(text[e.kind]);
  }

  /** Your live player state (profile screen), or null before the first update. */
  localPlayer(): PlayerView | null {
    return this.localState() ?? null;
  }

  /** For bug reports: current frame rate and ping. */
  diagnostics(): { fps: number; pingMs: number } {
    const s = this.net.snapshot(performance.now());
    return { fps: s.fps, pingMs: Math.round(s.ping ?? 0) };
  }

  /** Display names of everyone else in the match (cheat reports). */
  otherPlayerNames(): string[] {
    const names: string[] = [];
    this.room.state.roster?.forEach((r, id) => {
      if (id !== this.localId && !r.isBot) names.push(r.name);
    });
    return names.sort((a, b) => a.localeCompare(b));
  }

  /** Targets panel: open your code ("<minutes>x<max hunters>") or close it ("off"). */
  requestMyCode(value: string): void {
    this.pendingMyCode = value;
  }

  /** Targets panel: hunt a player by code ('-' stops hunting). */
  requestHunt(code: string): void {
    this.pendingHunt = code;
  }

  /** Targets panel: use a golden tracker on a player. */
  requestTrack(playerId: string): void {
    this.pendingTrack = playerId;
  }

  private targetsInfo(me: PlayerView): TargetsInfo {
    const roster = this.room.state.roster;
    const nameOf = (id: string): string | null => (id ? (roster.get(id)?.name ?? null) : null);
    const players: TargetsInfo['players'] = [];
    roster.forEach((r, id) => {
      if (id !== this.localId) players.push({ id, name: r.name, isBot: r.isBot });
    });
    players.sort((a, b) => Number(a.isBot) - Number(b.isBot) || a.name.localeCompare(b.name));
    return {
      myCode: {
        code: this.myCode.code,
        secondsLeft: this.myCode.code
          ? Math.max(0, Math.round((this.myCode.closesAt - performance.now()) / 1000))
          : 0,
        maxHunters: this.myCode.maxHunters,
        hunters: this.myCode.hunters,
      },
      huntName: nameOf(me.huntTargetId),
      trackers: me.trackers,
      trackName: nameOf(me.trackTargetId),
      trackLeft: me.trackLeft,
      players,
    };
  }

  /** Retries the same match for a while (the server keeps our spot for 20 s). */
  private async reconnect(token: string): Promise<void> {
    if (this.reconnecting) return;
    this.reconnecting = true;
    this.input.clear();
    show(byId('reconnect-banner'), true);
    const deadline = performance.now() + RECONNECT_WINDOW_MS;
    while (this.running && performance.now() < deadline) {
      try {
        const room = await reconnectArena(token);
        if (!this.running) {
          void room.leave(true).catch(() => undefined);
          return;
        }
        this.sentAt.clear();
        this.bindRoom(room);
        this.reconnecting = false;
        show(byId('reconnect-banner'), false);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, RECONNECT_RETRY_MS));
      }
    }
    this.reconnecting = false;
    show(byId('reconnect-banner'), false);
    if (!this.running) return;
    this.stop();
    this.callbacks.onExit('Connection lost.');
  }

  start(): void {
    this.bindRoom(this.room);
    byId<HTMLButtonElement>('scope-btn').onclick = () => this.input.toggleScope();
    this.ctx.scene.add(this.world);
    this.fitCamera();
    window.addEventListener('resize', this.fitCamera);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.input.enabled = true;
    this.input.onScoreboard = (v) => this.hud.setScoreboard(v);
    this.hud.reset();
    this.netUi.reset();
    this.tips.reset();
    this.startedAt = performance.now();
    this.input.onCameraUsed = () => this.tips.markUsed('look');
    this.hud.setVisible(true);
    this.running = true;
    this.lastFrame = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  /**
   * Hint only ("E to grab X's pistol"): an armed player close in front of you. The server
   * decides whether the grab really happens (range, angle, cooldown, rolls).
   */
  private grabbable(me: PlayerView): string | null {
    if (!me.alive) return null;
    for (const [id, r] of this.remotes) {
      const p = this.room.state.players.get(id);
      if (!p || !p.alive || !isWeaponId(p.weapon) || p.weapon === 'fists' || slotOf(p.weapon) === null)
        continue;
      const dx = r.lastX - this.localRender.x;
      const dz = r.lastZ - this.localRender.z;
      if (dx * dx + dz * dz > GRAB_RANGE * GRAB_RANGE) continue;
      if (Math.abs(angleDiff(this.aim, Math.atan2(dz, dx))) > GRAB_CONE) continue;
      return `${p.name}'s ${WEAPONS[p.weapon].displayName}`;
    }
    return null;
  }

  /** The match's district theme: UI colours + art and the world's neon, the same for everyone. */
  private enterDistrict(id: ThemeId): void {
    const first = this.theme === '';
    this.theme = id;
    applyTheme(id);
    setDistrictColor(THEME_DEFS[id].vars.accent);
    if (first) toast(`Welcome to the ${THEME_DEFS[id].label} District`, 3200);
  }

  /** Sniper / rifle scope: first person along the aim, zoomed, slower look, scope overlay. */
  private updateScope(me: PlayerView | null): void {
    const long = me !== null && me.alive && (me.weapon === 'sniper' || me.weapon === 'rifle');
    this.input.scopeCapable = long;
    show(byId('touch-scope'), long);
    const want = long && this.input.scoped;
    const btn = byId<HTMLButtonElement>('scope-btn');
    show(btn, long && this.device !== 'touch');
    btn.classList.toggle('on', want);
    btn.textContent = want ? '◎ SCOPE ON — right click to exit' : '◎ SCOPE';
    if (want && !this.scope && me) {
      this.scope = { mode: this.cameraRig.mode, view: this.cameraRig.saveView() };
      this.cameraRig.zoomFov = me.weapon === 'sniper' ? SNIPER_FOV : RIFLE_FOV;
      this.setCameraMode('first');
      this.cameraRig.faceAim(this.aim);
      this.input.lookScale = this.cameraRig.zoomFov / 72;
      show(byId('scope-overlay'), true);
      document.body.classList.add('scoped');
    } else if (!want && this.scope) {
      const back = this.scope;
      this.scope = null;
      this.cameraRig.zoomFov = null;
      this.input.lookScale = 1;
      this.setCameraMode(back.mode);
      this.cameraRig.restoreView(back.view);
      show(byId('scope-overlay'), false);
      document.body.classList.remove('scoped');
    }
  }

  stop(): void {
    if (!this.running) return;
    if (this.scope) {
      this.scope = null;
      this.cameraRig.zoomFov = null;
      this.input.lookScale = 1;
      show(byId('scope-overlay'), false);
      document.body.classList.remove('scoped');
    }
    this.theme = '';
    applyTheme(DEFAULT_THEME); // menus are Gold
    setDistrictColor(THEME_DEFS[DEFAULT_THEME].vars.accent);
    this.running = false;
    cancelAnimationFrame(this.rafId);
    this.input.enabled = false;
    this.input.clear();
    this.hud.setVisible(false);
    this.hud.setPickupHint(null);
    this.death.hide();
    this.tags.clearAll();
    this.effects.clear();
    this.barriers.clear();
    this.world.removeFromParent();
    window.removeEventListener('resize', this.fitCamera);
    updateCutaway(this.ctx.camera, null);
    this.setCameraMode('top'); // menus use the top-down camera
    show(byId('crosshair'), false);
    for (const r of this.remotes.values()) r.view.dispose();
    this.remotes.clear();
    this.local?.dispose();
    this.local = null;
  }

  async leave(): Promise<void> {
    this.stop();
    await this.room.leave(true).catch(() => undefined);
  }

  private onPatch(): void {
    const now = performance.now();
    const state = this.room.state;
    if (!state.players) return;
    this.net.addPatch(now);
    this.serverTimeAtPatch = state.time;
    this.patchAt = now;
    if (state.theme && state.theme !== this.theme) this.enterDistrict(themeOf(state.theme));
    state.players.forEach((p, id) => {
      if (id === this.localId) {
        this.onLocalPatch(p, now);
        return;
      }
      let r = this.remotes.get(id);
      if (!r) {
        const view = new CharacterView(id, this.models, false, p.isBot, {
          skin: p.skin,
          accent: p.accent,
          paint: p.paint,
          gear: p.gear,
        });
        this.ctx.scene.add(view.root);
        r = { view, buffer: new SnapshotBuffer(), lastX: p.x, lastZ: p.z };
        this.remotes.set(id, r);
      }
      r.buffer.push(now, p.x, p.z, p.aim, p.y, p.rollT >= 0, p.jumpT >= 0);
    });
    for (const id of [...this.remotes.keys()]) {
      if (!state.players.get(id)) {
        this.remotes.get(id)?.view.dispose();
        this.remotes.delete(id);
        this.tags.remove(id);
      }
    }
  }

  private onLocalPatch(p: PlayerView, now: number): void {
    if (!this.local) {
      this.local = new CharacterView(this.localId, this.models, true, false, {
        skin: p.skin,
        accent: p.accent,
        paint: p.paint,
        gear: p.gear,
      });
      this.ctx.scene.add(this.local.root);
      this.predictor.reset(moverFromView(p));
      this.cameraRig.snapTo(p.x, p.z);
    }
    if (!p.alive) {
      this.predictor.reset(moverFromView(p));
    } else {
      this.predictor.reconcile(moverFromView(p), p.ack);
    }
    if (p.ack > this.lastAck) {
      const sent = this.sentAt.get(p.ack);
      if (sent !== undefined) {
        const sample = Math.max(1, now - sent - SERVER_HOLD_MS);
        // Ignore samples from stalled frames / backgrounded tabs.
        if (sample < MAX_PING_SAMPLE_MS) {
          this.net.addPing(sample);
        }
      }
      for (const s of this.sentAt.keys()) if (s <= p.ack) this.sentAt.delete(s);
      this.lastAck = p.ack;
    }
  }

  private localState(): PlayerView | undefined {
    // `players` is undefined until the first state arrives.
    return this.room.state.players?.get(this.localId);
  }

  /**
   * Light aim assist for stick / touch players: snaps toward the nearest visible enemy within
   * ~20° and 16 m. Only changes the aim *input* (the server still validates every hit).
   */
  private assistAim(): void {
    let best: { a: number; d: number; score: number } | null = null;
    for (const [id, r] of this.remotes) {
      const p = this.room.state.players.get(id);
      if (!p?.alive) continue;
      const dx = r.lastX - this.localRender.x;
      const dz = r.lastZ - this.localRender.z;
      const d = Math.hypot(dx, dz);
      if (d > 16 || d < 0.3) continue;
      const a = Math.atan2(dz, dx);
      const off = Math.abs(angleDiff(this.aim, a));
      if (off > 0.36) continue;
      const score = off + d * 0.01;
      if (!best || score < best.score) best = { a, d, score };
    }
    if (best) {
      this.aim = best.a;
      this.aimDist = best.d;
    }
  }

  private updateAim(): void {
    this.raycaster.setFromCamera(this.ndc, this.ctx.camera);
    if (this.raycaster.ray.intersectPlane(this.aimPlane, this.aimPoint)) {
      const dx = this.aimPoint.x - this.localRender.x;
      const dz = this.aimPoint.z - this.localRender.z;
      if (dx * dx + dz * dz > 0.04) this.aim = angleFromDir(dx, dz);
      this.aimDist = Math.hypot(dx, dz);
    }
  }

  /** One fixed input step: sample → send → predict. */
  private inputStep(now: number): void {
    const me = this.localState();
    const s = this.input.sample();
    this.device = s.device;
    // No inputs while reconnecting or before the first state (they'd only be dropped).
    if (this.reconnecting || !this.room.state.players) return;
    // Movement is relative to the camera: W / stick-up always walks away from it.
    const move = cameraRelative(s.moveX, s.moveZ, this.cameraRig.yaw);
    const looking = this.cameraRig.mode !== 'top';
    if (looking) {
      // Shoulder / first person: you aim where you look (crosshair).
      this.aim = this.cameraRig.lookAngle;
      this.aimDist = this.cameraRig.lookDistance;
    } else if (s.aimStick) {
      // Twin-stick aim: stick direction through the camera; push further = throw further.
      const a = cameraRelative(s.aimStick.x, s.aimStick.z, this.cameraRig.yaw);
      this.aim = Math.atan2(a.z, a.x);
      this.aimDist = 4 + 11 * Math.min(1, Math.hypot(s.aimStick.x, s.aimStick.z));
    } else if (s.device === 'kbm') {
      this.ndc.set(s.mouseNdcX, s.mouseNdcY);
      this.updateAim();
    } else if (Math.hypot(move.x, move.z) > 0.2) {
      // No aim input on pad / touch: face where you move.
      this.aim = Math.atan2(move.z, move.x);
      this.aimDist = 8;
    }
    if (!looking && s.device !== 'kbm' && (s.attack || s.aimStick || s.throw)) this.assistAim();
    this.seq += 1;
    const msg: InputMessage = {
      seq: this.seq,
      moveX: Math.round(move.x * 1000) / 1000,
      moveZ: Math.round(move.z * 1000) / 1000,
      aim: Math.round(this.aim * 1000) / 1000,
      attack: s.attack,
      interact: s.interact,
      reload: s.reload,
      jump: s.jump,
      roll: s.roll,
      sprint: s.sprint && !this.scope, // no sprinting while looking through a scope
      crouch: s.crouch,
      barrier: s.barrier,
      dome: s.dome,
      hunt: this.pendingHunt,
      myCode: this.pendingMyCode,
      track: this.pendingTrack,
      throw: s.throw,
      drop: s.drop,
      slot: s.slot,
      aimDist: Math.round(this.aimDist * 100) / 100,
    };
    this.pendingHunt = '';
    this.pendingMyCode = '';
    this.pendingTrack = '';
    this.localSprinting = s.sprint && (s.moveX !== 0 || s.moveZ !== 0);
    // Count uses (presses, not holds) so teaching tips can retire.
    if (this.localSprinting && !this.prevSprint) this.tips.markUsed('sprint');
    if (s.crouch && !this.prevCrouch) this.tips.markUsed('crouch');
    this.prevSprint = this.localSprinting;
    this.prevCrouch = s.crouch;
    if (s.jump) this.tips.markUsed('jump');
    if (s.roll) this.tips.markUsed('roll');
    if (s.throw) this.tips.markUsed('grenade');
    if (s.barrier) this.tips.markUsed('barrier');
    this.room.send(ClientMsg.Input, msg);
    this.sentAt.set(this.seq, now);
    if (this.sentAt.size > 200) {
      const first = this.sentAt.keys().next().value;
      if (first !== undefined) this.sentAt.delete(first);
    }
    if (me?.alive && this.predictor.isInitialized) {
      const slowed = me.slowed || s.attack;
      // Inside a dumpster the server ignores movement — predict the same.
      const inside = me.stealth === StealthLevel.Dumpster;
      const predicted: InputMessage = inside
        ? { ...msg, moveX: 0, moveZ: 0, jump: false, roll: false, sprint: false, crouch: false }
        : msg;
      this.localCrouching = isCrouching(this.predictor.state, predicted, slowed);
      this.predictor.applyLocal(predicted, slowed);
      if (s.attack) this.predictLocalAttack(me, now);
      if (s.throw && me.grenades > 0) {
        this.local?.playGesture();
        this.audio.play('throw');
      }
    }
  }

  private useKey(): string {
    return promptFor('interact', this.device);
  }

  /** Plays our own attack animation/sound immediately (the server still decides the outcome). */
  private predictLocalAttack(me: PlayerView, now: number): void {
    if (now < this.localNextAttack || me.reloading || !this.local) return;
    const wid = isWeaponId(me.weapon) ? me.weapon : 'fists';
    const def = WEAPONS[wid];
    if (def.kind === 'hitscan' && me.mag <= 0) {
      this.audio.play('empty');
      this.localNextAttack = now + 250;
      return;
    }
    this.localNextAttack = now + def.cooldown * 1000;
    let combo = 1;
    if (def.kind === 'melee' && def.combo) {
      if (now - this.localLastMelee > def.combo.resetAfter * 1000) this.localCombo = 0;
      this.localCombo = (this.localCombo % def.combo.hits) + 1;
      combo = this.localCombo;
      this.localLastMelee = now;
    }
    this.local.playAttack(wid, combo);
    if (def.kind === 'hitscan') {
      const dir = { x: Math.cos(this.aim), z: Math.sin(this.aim) };
      this.effects.muzzleFlash(this.localRender.x + dir.x * 0.6, this.localRender.z + dir.z * 0.6);
      this.audio.play(wid === 'shotgun' ? 'shotgun' : 'pistol');
      this.cameraRig.shake(wid === 'shotgun' ? 0.18 : 0.06);
    } else {
      this.audio.play(wid === 'fists' ? 'swing_light' : 'swing');
    }
  }

  private readonly frame = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, Math.max(0, now - this.lastFrame) / 1000);
    this.lastFrame = now;

    this.acc += dt * 1000;
    let steps = 0;
    while (this.acc >= STEP_MS && steps < MAX_STEPS_PER_FRAME) {
      this.inputStep(now);
      this.acc -= STEP_MS;
      steps += 1;
    }
    if (steps === MAX_STEPS_PER_FRAME) this.acc = 0;

    this.renderFrame(now, dt);
  };

  /** Bottom-of-screen key prompts for the current situation and device. */
  private updateTips(me: PlayerView, pos: { x: number; z: number }): void {
    let notice: string | null = null;
    let enemyNear = false;
    for (const r of this.remotes.values()) {
      if (Math.hypot(r.lastX - pos.x, r.lastZ - pos.z) < 9) enemyNear = true;
    }
    this.room.state.items.forEach((it) => {
      if (notice || !it.active || Math.hypot(it.x - pos.x, it.z - pos.z) > 2.6) return;
      if (it.kind === 'armor') {
        notice =
          me.armor >= MAX_ARMOR ? 'Armor full — come back after a hit' : 'Walk over the vest to wear it';
      } else if (it.kind === 'medkit') {
        notice = me.hp >= MAX_HP ? 'Health full — save the medkit for later' : 'Walk over the medkit to heal';
      }
    });
    const wid = isWeaponId(me.weapon) ? me.weapon : 'fists';
    const st = this.predictor.state;
    this.tips.update({
      device: this.device,
      alive: me.alive,
      moving: Math.hypot(st.vx, st.vz) > 1,
      sprinting: this.localSprinting,
      stamina: st.stamina,
      crouching: this.localCrouching,
      stealth: me.stealth,
      inHedge: hedgeAt(pos) !== null,
      hp: me.hp,
      gunEmpty: WEAPONS[wid].kind === 'hitscan' && me.mag === 0 && !me.reloading,
      grenades: me.grenades,
      barrierReady: me.barrierCd === 0,
      trackers: me.trackers,
      lookMode: this.cameraRig.mode !== 'top',
      enemyNear,
      elapsed: (performance.now() - this.startedAt) / 1000,
      notice,
    });
  }

  private renderFrame(now: number, dt: number): void {
    const state = this.room.state;
    if (!state.players) {
      this.ctx.render(); // first state not decoded yet
      return;
    }
    const me = this.localState();
    const camera = this.ctx.camera;

    this.updateScope(me ?? null);
    this.charShadows.begin();
    // Local player (predicted).
    if (me && this.local) {
      const alpha = Math.min(1, this.acc / STEP_MS);
      const pos = me.alive ? this.predictor.renderPos(alpha, dt) : { x: me.x, z: me.z };
      this.localRender = pos;
      this.local.update(dt, {
        x: pos.x,
        z: pos.z,
        aim: me.alive ? this.aim : me.aim,
        alive: me.alive,
        protected: me.protected,
        weapon: me.weapon,
        height: me.alive ? this.predictor.state.y : me.y,
        airborne: me.alive && this.predictor.state.jumpT >= 0,
        rolling: me.alive && this.predictor.state.rollT >= 0,
        sprinting: this.localSprinting && this.predictor.state.stamina > 0,
        reloading: me.reloading,
        crouching: me.alive && this.localCrouching,
        stealth: me.alive ? me.stealth : 0,
      });
      const cam = this.input.takeCamera(dt);
      if (cam.yaw !== 0) this.cameraRig.rotate(cam.yaw);
      if (cam.zoom !== 0) this.cameraRig.zoom(cam.zoom);
      if (cam.tilt !== 0) this.cameraRig.tilt(cam.tilt);
      if (cam.reset) this.cameraRig.resetView();
      if (cam.zoomStep) this.cameraRig.stepZoom();
      if (cam.lookYaw !== 0 || cam.lookPitch !== 0) this.cameraRig.lookBy(cam.lookYaw, cam.lookPitch);
      // Look a little toward the aim so you see more of what you're aiming at.
      const ahead = me.alive ? Math.min(2.2, this.aimDist * 0.22) : 0;
      const looking = this.cameraRig.mode !== 'top';
      this.cameraRig.setCrouching(this.localCrouching);
      const height = me.alive ? this.predictor.state.y : me.y;
      this.cameraRig.update(
        pos.x,
        pos.z,
        dt,
        Math.cos(this.aim) * ahead,
        Math.sin(this.aim) * ahead,
        height, // the camera rises with you (roof deck, car roofs)
      );
      // First person: your own body would block the view.
      this.local.root.visible = this.cameraRig.mode !== 'first' || !me.alive;
      if (me.alive && me.stealth !== StealthLevel.Dumpster)
        this.charShadows.add(pos.x, pos.z, height, me.stealth === StealthLevel.Hedge ? 0.4 : 1);
      // Cut-away of buildings in front of the camera only makes sense from above.
      updateCutaway(camera, looking ? null : pos);
      this.hud.updateLocal(me);
      this.hud.setStamina(me.alive ? this.predictor.state.stamina : 100);
      this.hud.setStealth(me.stealth, me.hideLeft, me.alive);
      this.hud.setBarrier(me.barrierCd, me.alive);
      this.updateTips(me, pos);
      if (me.alive) this.death.hide();
      else this.death.update(me.respawnIn);
      this.tags.update(
        this.localId,
        me.name,
        pos.x,
        pos.z,
        me.hp / 100,
        me.alive,
        false,
        camera,
        me.alive ? this.predictor.state.y : me.y,
      );
    }

    // Remote players (interpolated ~100 ms in the past).
    const renderTime = now - INTERPOLATION_DELAY_MS;
    for (const [id, r] of this.remotes) {
      const p = state.players.get(id);
      const s = r.buffer.sample(renderTime);
      if (!p || !s) continue;
      r.lastX = s.x;
      r.lastZ = s.z;
      r.view.setCastShadow(
        Math.hypot(s.x - this.localRender.x, s.z - this.localRender.z) < SHADOW_CASTER_RANGE,
      );
      r.view.update(dt, {
        x: s.x,
        z: s.z,
        aim: s.aim,
        alive: p.alive,
        protected: p.protected,
        weapon: p.weapon,
        height: s.h,
        airborne: s.air,
        rolling: s.roll,
        sprinting: p.sprinting,
        reloading: p.reloading,
        crouching: p.crouching,
        stealth: 0,
      });
      this.tags.update(id, p.name, s.x, s.z, p.hp / 100, p.alive, p.isBot, camera, s.h);
      if (p.alive) this.charShadows.add(s.x, s.z, s.h);
    }
    this.charShadows.end();

    // World entities.
    const t = now / 1000;
    this.coins.update(state.coins, t);
    this.items.update(state.items, t);
    const serverNow = this.serverTimeAtPatch + (now - this.patchAt) / 1000;
    this.grenades.update(state.grenades, serverNow, t);
    this.barriers.update(state.barriers, serverNow, t, dt);
    this.effects.update(dt, camera);
    if (me?.alive) {
      const near = this.items.nearestWeapon(
        state.items,
        this.localRender.x,
        this.localRender.z,
        ITEM_PICKUP_RADIUS,
      );
      let hint: string | null = null;
      if (me.stealth === StealthLevel.Dumpster) {
        hint = null; // the action tips show how to get out
      } else if (near && isWeaponId(near)) {
        const slot = slotOf(near);
        const current = slot === 'melee' ? me.meleeWeapon : slot === 'gun' ? me.gunWeapon : '';
        hint =
          current && isWeaponId(current)
            ? `${this.useKey()} to swap ${WEAPONS[current].displayName} for ${WEAPONS[near].displayName}`
            : `${this.useKey()} to pick up ${WEAPONS[near].displayName}`;
      } else if (this.grabbable(me)) {
        hint = `${this.useKey()} to grab ${this.grabbable(me)}`;
      } else if (dumpsterNear(this.localRender, PLAYER_RADIUS)) {
        hint = `${this.useKey()} to hide in / search the dumpster`;
      }
      this.hud.setPickupHint(hint);
    } else {
      this.hud.setPickupHint(null);
    }

    // Scoreboard / top 5 come from the public roster (players you can't see are listed too).
    const all: ScoreRow[] = [];
    state.roster.forEach((r, id) =>
      all.push({ id, name: r.name, isBot: r.isBot, points: r.points, kills: r.kills, deaths: r.deaths }),
    );

    // Minimap: only players the server sends us (hidden players stay hidden).
    const dots: MinimapPlayer[] = [];
    for (const [id, r] of this.remotes) {
      const p = state.players.get(id);
      if (p) dots.push({ x: r.lastX, z: r.lastZ, isBot: p.isBot, alive: p.alive });
    }
    // Targets: golden-tracker route (A* on the shared nav grid) and the last hunt ping.
    const tracked = me?.trackTargetId ? state.players.get(me.trackTargetId) : undefined;
    const trackedAt = tracked ? this.renderedPosition(me?.trackTargetId ?? '') : undefined;
    if (trackedAt && me?.alive) {
      if (now - this.routeAt > 400) {
        this.routeAt = now;
        this.route = findPath(this.localRender, trackedAt) ?? [trackedAt];
      }
    } else {
      this.route = [];
    }
    const ping = this.huntPing && me?.huntTargetId === this.huntPing.targetId ? this.huntPing : null;
    const pingAge = ping ? (now - ping.at) / 1000 : 0;
    this.routeView.update(
      this.localRender,
      this.route,
      trackedAt ?? null,
      ping ? { x: ping.x, z: ping.z, lost: ping.lost, age: pingAge } : null,
      t,
    );

    // Shared time of day from the server (also drives stealth ranges there).
    const dayTime = state.dayTime;
    this.lighting?.update(dayTime, this.localRender.x, this.localRender.z);
    this.hud.setClock(dayTime);
    this.minimap.setNight(this.lighting?.night ?? 0);
    this.minimap.draw(this.localRender.x, this.localRender.z, this.cameraRig.yaw, this.aim, dots, {
      hunt: ping ? { x: ping.x, z: ping.z, lost: ping.lost, age: pingAge } : null,
      track: trackedAt ?? null,
      route: this.route,
    });
    this.hud.updatePlayers(all, this.localId);
    this.net.addFrame(now);
    if (now - this.lastNetUi > 500) {
      this.lastNetUi = now;
      this.net.online = navigator.onLine;
      this.netUi.update(this.net.snapshot(now), this.reconnecting);
      if (me) this.onTargetsInfo(this.targetsInfo(me));
    }
    this.hud.tick(now);

    this.ctx.render();
  }
}
