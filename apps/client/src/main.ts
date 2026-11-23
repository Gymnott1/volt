/** Entry point: loading screen → main menu → game session (+ settings / Esc menu). */
import './styles.css';
import { AudioEngine } from './audio/audio';
import { Game } from './game/Game';
import { InputController } from './input/input';
import { GuestErrorCode, timeOfDay } from '@street-arena/shared';
import { ApiError, loginGuest, signOutDevice } from './net/api';
import { AgeGate } from './ui/ageGate';
import { ControlsPanel, renderControls } from './ui/controlsPanel';
import { NetStatusUi, measureServer } from './ui/netPanel';
import {
  clearRoomFromUrl,
  huntCodeFromUrl,
  inviteLink,
  roomFromUrl,
  shareLink,
  targetLink,
  toast,
} from './ui/share';
import { TargetsPanel } from './ui/targetsPanel';
import { SERVER_HTTP_URL } from './config';
import { joinArena } from './net/connection';
import { loadAssets } from './render/assets';
import { updateCutaway } from './render/cutaway';
import type { CarRenderer } from './render/cars';
import { QUALITY } from './render/quality';
import { DayNightLighting } from './render/dayNight';
import { buildMap, setGroundDetail } from './render/mapBuilder';
import { renderMapSnapshot } from './render/mapSnapshot';
import { renderCharacterPreview, renderCharacterThumbs } from './render/characterThumbs';
import { CreditsPanel } from './ui/creditsPanel';
import { ReportPanel } from './ui/reportPanel';
import { ProfilePanel } from './ui/profilePanel';
import { applyTheme, DEFAULT_THEME } from './ui/themes';
import { version as CLIENT_VERSION } from '../package.json';
import { CharacterPanel } from './ui/characterPanel';
import { SceneContext } from './render/scene';
import { byId, show } from './ui/dom';
import { Hud } from './ui/hud';
import { LoadingScreen } from './ui/loading';
import { MainMenu } from './ui/menu';
import { NameTags } from './ui/nameTags';
import { PauseMenu } from './ui/pauseMenu';
import { SettingsPanel, type Settings } from './ui/settings';

/** Controls listed on the main menu (the panel shows all of them). */
const MENU_CONTROLS = ['move', 'attack', 'sprint', 'jump', 'roll', 'crouch', 'interact', 'look'] as const;

function isTouchDevice(): boolean {
  return window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(pointer: fine)').matches;
}

// Theme first (no flash of the default colours), then reveal the page: styles.css is applied once
// its import above has run (see index.html).
applyTheme(DEFAULT_THEME); // the menu is Gold; each match brings its own district theme
document.documentElement.classList.add('styled');

async function boot(): Promise<void> {
  const loading = new LoadingScreen();
  loading.setProgress(0.05, 'Starting engine…');

  const settingsPanel = new SettingsPanel();
  const canvas = byId<HTMLCanvasElement>('game-canvas');
  const ctx = new SceneContext(canvas);
  const audio = new AudioEngine();
  let game: Game | null = null;
  let carRenderer: CarRenderer | null = null;

  const applySettings = (s: Settings): void => {
    const q = QUALITY[s.graphics];
    ctx.applySettings({
      shadows: s.shadows,
      shadowMapSize: q.shadowMapSize,
      anisotropy: q.anisotropy,
      pixelRatio: s.pixelRatio,
      postFx: s.postFx,
    });
    if (carRenderer) carRenderer.reflections = q.reflections;
    setGroundDetail(q.groundDetail);
    // Low: no backdrop blur behind panels (it re-composites the 3D view every frame).
    document.body.classList.toggle('gfx-low', s.graphics === 'low');
    audio.setVolumes({ master: s.masterVolume, sfx: s.sfxVolume });
    game?.setCameraShake(s.cameraShake);
    game?.setCameraMode(s.cameraMode);
  };
  applySettings(settingsPanel.current);
  settingsPanel.onChange = applySettings;

  const models = await loadAssets(
    (f) => loading.setProgress(0.05 + f * 0.8, `Loading assets… ${Math.round(f * 100)}%`),
    { renderer: ctx.renderer, lod: QUALITY[settingsPanel.current.graphics].lod },
  );
  loading.setProgress(0.9, 'Building the block…');
  const map = buildMap(models);
  ctx.scene.add(map.group);
  const lighting = new DayNightLighting(ctx, map.group, map.lampHeads);
  carRenderer = map.cars;
  // Too slow for the chosen preset (e.g. the GPU name was hidden): switch to Low once, and say so.
  ctx.fpsWatch.onSlow = () => {
    if (settingsPanel.current.graphics === 'low') return;
    try {
      if (localStorage.getItem('volt-district.auto-low') === '1') return; // only ever once
      localStorage.setItem('volt-district.auto-low', '1');
    } catch {
      // storage unavailable — still switch for this session
    }
    settingsPanel.setPreset('low');
    toast('Running slowly — graphics set to Low. You can change it in Settings.', 6000);
  };
  lighting.cars = map.cars;
  lighting.details = map.details;
  applySettings(settingsPanel.current); // again, now that the map's textures / cars exist
  lighting.update(0.5, 0, 0); // the aerial minimap image is always taken at noon
  // Aerial photo of the district for the minimap (only the map is in the scene right now).
  const aerial = renderMapSnapshot(ctx);
  // Character portraits for the picker (rendered once from the real models).
  const character = new CharacterPanel(renderCharacterThumbs(ctx, models), (look) =>
    renderCharacterPreview(ctx, models, look),
  );
  ctx.camera.position.set(0, 40, 40);
  ctx.camera.lookAt(0, 0, 0);
  ctx.render();
  loading.setProgress(1, 'Ready');

  /** Dev only: a fixed menu camera + time of day for repeatable screenshots (scripts/ui-shots). */
  let devView: { pos: number[]; target: number[]; time: number; cut?: number[] } | null = null;
  if (import.meta.env.DEV) {
    // Exposed for the automated browser smoke test only; stripped from production builds.
    Object.assign(window, {
      __streetArenaStats: () => ({ ...ctx.stats }),
      __streetArenaCtx: ctx, // profiling scripts only
      __streetArenaView: (v: { pos: number[]; target: number[]; time: number; cut?: number[] } | null) => {
        devView = v;
      },
    });
    void import('./ui/devOverlay').then((m) => m.mountDevOverlay(ctx));
  }

  const input = new InputController(canvas);
  const hud = new Hud();
  const tags = new NameTags();
  const menu = new MainMenu();
  const pause = new PauseMenu();
  const ageGate = new AgeGate();
  // Touch devices: show touch notes + full-screen button; touch controls appear in game.
  const touchDevice = isTouchDevice();
  show(byId<HTMLParagraphElement>('mobile-notice'), touchDevice);
  /** Full screen + landscape lock where the browser allows it (touch devices). */
  const goLandscape = (): void => {
    const lock = (): void => {
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      void orientation.lock?.('landscape').catch(() => undefined);
    };
    if (document.fullscreenElement) lock();
    else void document.documentElement.requestFullscreen?.().then(lock, () => undefined);
  };
  byId<HTMLButtonElement>('fullscreen-btn').addEventListener('click', goLandscape);
  const applyDevice = (d: string): void => {
    const touchOn = d === 'touch';
    document.body.classList.toggle('touch-on', touchOn);
    input.touch.setVisible(touchOn && game !== null);
    // Menu: the essentials for the device you're using (full list under "All controls").
    renderControls(byId<HTMLUListElement>('menu-controls'), input.device, MENU_CONTROLS);
  };
  input.onDeviceChange = applyDevice;
  if (touchDevice) input.device = 'touch';
  applyDevice(input.device);

  /**
   * Guest login with the age gate: first-time players confirm their age before the request;
   * returning players (age-verified session) go straight in. The server re-checks either way.
   */
  const AGE_OK_KEY = 'volt-district.age-verified';
  const ageVerified = (): boolean => {
    try {
      return localStorage.getItem(AGE_OK_KEY) === '1';
    } catch {
      return false;
    }
  };
  const rememberAge = (): void => {
    try {
      localStorage.setItem(AGE_OK_KEY, '1');
    } catch {
      // private mode: they'll be asked again next time
    }
  };
  const login = async (name: string): Promise<Awaited<ReturnType<typeof loginGuest>> | null> => {
    if (ageVerified()) {
      try {
        return await loginGuest(name, undefined, character.look);
      } catch (err) {
        if (!(err instanceof ApiError) || err.code !== GuestErrorCode.AgeRequired) throw err;
      }
    }
    let message: string | undefined;
    for (;;) {
      const answer = await ageGate.ask(message);
      if (!answer) return null;
      try {
        const session = await loginGuest(name, answer, character.look);
        rememberAge();
        return session;
      } catch (err) {
        if (err instanceof ApiError && err.code === GuestErrorCode.AgeRestricted) {
          if (err.status === 403) {
            menu.setError(err.message);
            return null;
          }
          message = err.message;
          continue;
        }
        throw err;
      }
    }
  };

  // Slowly orbit the map behind the menu.
  let menuAngle = 0;
  let menuRaf = 0;
  const menuLoop = (): void => {
    menuAngle += 0.0015;
    if (devView) {
      const [px = 0, py = 0, pz = 0] = devView.pos;
      const [tx = 0, ty = 0, tz = 0] = devView.target;
      ctx.camera.position.set(px, py, pz);
      ctx.camera.lookAt(tx, ty, tz);
      lighting.update(devView.time, 0, 0);
      const [cx, cz] = devView.cut ?? [];
      updateCutaway(ctx.camera, cx !== undefined && cz !== undefined ? { x: cx, z: cz } : null);
    } else {
      ctx.camera.position.set(Math.cos(menuAngle) * 48, 34, Math.sin(menuAngle) * 48);
      ctx.camera.lookAt(0, 0, 0);
      // The menu shows the district at the current (shared) time of day.
      lighting.update(timeOfDay(Date.now()), 0, 0);
    }
    ctx.render();
    menuRaf = requestAnimationFrame(menuLoop);
  };

  const showMenu = (message?: string): void => {
    pause.setOpen(false);
    targets.close();
    menu.show(message);
    cancelAnimationFrame(menuRaf);
    menuRaf = requestAnimationFrame(menuLoop);
  };

  const setPaused = (paused: boolean): void => {
    pause.setOpen(paused);
    input.touch.setVisible(!paused && game !== null && input.device === 'touch');
    input.enabled = !paused && game !== null;
    if (paused) input.clear();
  };

  const leaveGame = (): void => {
    const g = game;
    game = null;
    setPaused(false);
    if (g) void g.leave().then(() => showMenu());
  };

  menu.onPlay = (name) => {
    if (touchDevice) goLandscape();
    audio.unlock();
    audio.play('click');
    menu.setBusy(true);
    void (async () => {
      try {
        // Returning players keep their account: the stored token is sent along and refreshed.
        const session = await login(name);
        if (!session) {
          menu.setBusy(false);
          return;
        }
        // A share link (?room=…) puts you in your friend's match if it's still running.
        const huntCode = huntCodeFromUrl(); // a target link also starts the hunt
        const room = await joinArena(session.token, roomFromUrl());
        clearRoomFromUrl();
        cancelAnimationFrame(menuRaf);
        menu.hide();
        audio.startAmbient();
        game = new Game(ctx, models, room, input, hud, tags, audio, netUi, {
          onExit: (reason) => {
            game = null;
            setPaused(false);
            showMenu(reason ?? undefined);
          },
        });
        game.setCameraShake(settingsPanel.current.cameraShake);
        game.setMapImage(aerial);
        game.setLighting(lighting);
        game.setCameraMode(settingsPanel.current.cameraMode);
        game.onTargetsInfo = (info) => targets.update(info);
        game.onHuntMessage = (text) => targets.setHuntMessage(text);
        game.start();
        if (huntCode) game.requestHunt(huntCode);
        applyDevice(input.device);
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.message
            : err instanceof Error && err.message
              ? err.message
              : 'Could not join. Please try again.';
        menu.setBusy(false);
        menu.setError(msg);
      }
    })();
  };

  menu.onSettings = () => {
    audio.unlock();
    audio.play('click');
    settingsPanel.open();
  };
  // Connection status: chip + details panel in game, quick server check on the menu.
  const netUi = new NetStatusUi();
  netUi.onToggle = (open) => {
    input.enabled = !open && !pause.isOpen && !controls.isOpen && game !== null;
    if (open) input.clear();
  };
  input.onNetPanel = () => netUi.toggle();
  const menuNet = byId<HTMLParagraphElement>('menu-net');
  const checkServer = async (): Promise<void> => {
    if (game) return;
    if (!navigator.onLine) {
      menuNet.textContent = 'You are offline — check your internet connection.';
      menuNet.className = 'menu-net bad';
      return;
    }
    const ms = await measureServer(SERVER_HTTP_URL);
    if (ms === null) {
      menuNet.textContent = 'Game server unreachable — check your internet connection.';
      menuNet.className = 'menu-net bad';
    } else {
      const q = ms < 120 ? 'good' : ms < 300 ? 'ok' : 'bad';
      menuNet.textContent = `Connection: ${q === 'good' ? 'good' : q === 'ok' ? 'fair' : 'slow'} · server ${Math.round(ms)} ms`;
      menuNet.className = `menu-net ${q}`;
    }
  };
  void checkServer();
  window.setInterval(() => void checkServer(), 8000);
  window.addEventListener('online', () => void checkServer());
  window.addEventListener('offline', () => void checkServer());

  // Targets: hunt by code / golden search.
  const targets = new TargetsPanel();
  targets.onToggle = (open) => {
    input.enabled = !open && !pause.isOpen && game !== null;
    if (open) input.clear();
  };
  targets.onHunt = (code) => game?.requestHunt(code);
  targets.onTrack = (id) => game?.requestTrack(id);
  targets.onMyCode = (value) => game?.requestMyCode(value);
  targets.onShareCode = (code) => {
    if (!game) return;
    void shareLink(targetLink(game.roomId, code), `Hunt me in Volt District! My code: ${code}`);
  };
  input.onTargets = () => {
    if (game) targets.toggle();
  };

  // T / R3 / CAM: next camera mode (remembered in settings).
  const CAMERA_LABEL = { top: 'Top-down', shoulder: 'Over the shoulder', first: 'First person' } as const;
  input.onCameraMode = () => {
    if (!game) return;
    const modes = ['top', 'shoulder', 'first'] as const;
    const next = modes[(modes.indexOf(game.cameraMode) + 1) % modes.length] ?? 'top';
    game.setCameraMode(next);
    settingsPanel.setCameraMode(next);
    toast(
      next === 'top'
        ? `Camera: ${CAMERA_LABEL[next]}`
        : `Camera: ${CAMERA_LABEL[next]} — click to capture the mouse, Esc to release`,
    );
  };

  const controls = new ControlsPanel();
  /** The controls panel pauses your inputs while it's open (the match keeps running). */
  const toggleControls = (): void => {
    audio.play('click');
    controls.toggle(input.device);
    if (controls.isOpen) game?.noteHelpOpened();
    input.enabled = !controls.isOpen && !pause.isOpen && game !== null;
    if (controls.isOpen) input.clear();
  };
  controls.onClose = () => {
    input.enabled = !pause.isOpen && game !== null;
  };
  input.onHelp = toggleControls;
  byId<HTMLButtonElement>('help-btn').addEventListener('click', toggleControls);
  byId<HTMLButtonElement>('menu-controls-btn').addEventListener('click', toggleControls);
  pause.onControls = toggleControls;
  pause.onTargets = () => {
    setPaused(false);
    targets.open();
  };
  byId<HTMLButtonElement>('menu-share-btn').addEventListener('click', () => {
    void shareLink(inviteLink(), 'Play Volt District with me — a fast online street brawler.');
  });
  const reports = new ReportPanel({
    context: () => ({
      version: CLIENT_VERSION,
      userAgent: navigator.userAgent.slice(0, 300),
      screen: `${Math.round(window.innerWidth)}x${Math.round(window.innerHeight)}`,
      graphics: settingsPanel.current.graphics,
      device: input.device,
      fps: Math.min(1000, game ? game.diagnostics().fps : ctx.stats.fps),
      pingMs: Math.min(60_000, game ? game.diagnostics().pingMs : 0),
      online: navigator.onLine,
      inGame: game !== null,
    }),
    players: () => game?.otherPlayerNames() ?? [],
    roomId: () => game?.roomId ?? null,
  });
  reports.onToggle = (open) => {
    input.enabled = !open && !pause.isOpen && game !== null;
    if (open) input.clear();
  };
  byId<HTMLButtonElement>('menu-report-btn').addEventListener('click', () => reports.open());
  byId<HTMLButtonElement>('pause-report').addEventListener('click', () => {
    setPaused(false);
    reports.open();
  });
  const profile = new ProfilePanel({
    me: () => game?.localPlayer() ?? null,
    portrait: () => renderCharacterPreview(ctx, models, character.look),
    rename: async (name) => {
      const out = await loginGuest(name, undefined, character.look);
      byId<HTMLInputElement>('name-input').value = out.name;
    },
    customize: () => {
      if (game) setPaused(false);
      character.open();
    },
    report: () => reports.open(),
    signOut: () => {
      signOutDevice();
      location.reload();
    },
  });
  profile.onToggle = (open) => {
    input.enabled = !open && !pause.isOpen && game !== null;
    if (open) input.clear();
  };
  input.onProfile = () => profile.toggle();
  byId<HTMLButtonElement>('menu-profile-btn').addEventListener('click', () => profile.open());
  byId<HTMLButtonElement>('pause-profile').addEventListener('click', () => {
    setPaused(false);
    profile.open();
  });
  const credits = new CreditsPanel(models.credits);
  byId<HTMLButtonElement>('menu-credits-btn').addEventListener('click', () => credits.open());
  credits.onClose = () => audio.play('click');
  byId<HTMLButtonElement>('pause-share').addEventListener('click', () => {
    void shareLink(inviteLink(game?.roomId), 'Join my Volt District match!');
  });
  pause.onResume = () => setPaused(false);
  pause.onSettings = () => settingsPanel.open();
  pause.onLeave = leaveGame;
  settingsPanel.onClose = () => audio.play('click');

  input.onEscape = () => {
    if (profile.isOpen) {
      profile.close();
      return;
    }
    if (reports.isOpen) {
      reports.close();
      return;
    }
    if (credits.isOpen) {
      credits.close();
      return;
    }
    if (character.isOpen) {
      character.close();
      return;
    }
    if (targets.isOpen) {
      targets.close();
      return;
    }
    if (netUi.isOpen) {
      netUi.close();
      return;
    }
    if (controls.isOpen) {
      controls.close();
      return;
    }
    if (settingsPanel.isOpen) {
      settingsPanel.close();
      return;
    }
    if (game) setPaused(!pause.isOpen);
  };

  loading.hide();
  showMenu();
}

boot().catch((err: unknown) => {
  console.error(err);
  const label = document.getElementById('loading-label');
  if (label) label.textContent = 'Failed to start. Please reload the page.';
});
