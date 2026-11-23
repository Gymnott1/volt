/** Entry point: loading screen → main menu → game session (+ settings / Esc menu). */
import './styles.css';
import { AudioEngine } from './audio/audio';
import { Game } from './game/Game';
import { InputController } from './input/input';
import { GuestErrorCode, timeOfDay } from '@street-arena/shared';
import { ApiError, loginGuest } from './net/api';
import { AgeGate } from './ui/ageGate';
import { ControlsPanel, renderControls } from './ui/controlsPanel';
import { NetStatusUi, measureServer } from './ui/netPanel';
import { clearRoomFromUrl, inviteLink, roomFromUrl, shareLink, toast } from './ui/share';
import { TargetsPanel } from './ui/targetsPanel';
import { SERVER_HTTP_URL } from './config';
import { joinArena } from './net/connection';
import { loadAssets } from './render/assets';
import { DayNightLighting } from './render/dayNight';
import { buildMap } from './render/mapBuilder';
import { renderMapSnapshot } from './render/mapSnapshot';
import { renderCharacterThumbs } from './render/characterThumbs';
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

async function boot(): Promise<void> {
  const loading = new LoadingScreen();
  loading.setProgress(0.05, 'Starting engine…');

  const settingsPanel = new SettingsPanel();
  const canvas = byId<HTMLCanvasElement>('game-canvas');
  const ctx = new SceneContext(canvas);
  const audio = new AudioEngine();
  let game: Game | null = null;

  const applySettings = (s: Settings): void => {
    ctx.applySettings({ shadows: s.shadows, pixelRatio: s.pixelRatio, postFx: s.postFx });
    audio.setVolumes({ master: s.masterVolume, sfx: s.sfxVolume });
    game?.setCameraShake(s.cameraShake);
    game?.setCameraMode(s.cameraMode);
  };
  applySettings(settingsPanel.current);
  settingsPanel.onChange = applySettings;

  const models = await loadAssets((f) =>
    loading.setProgress(0.05 + f * 0.8, `Loading assets… ${Math.round(f * 100)}%`),
  );
  loading.setProgress(0.9, 'Building the block…');
  const map = buildMap(models);
  ctx.scene.add(map.group);
  const lighting = new DayNightLighting(ctx, map.group, map.lampHeads);
  lighting.update(0.5, 0, 0); // the aerial minimap image is always taken at noon
  // Aerial photo of the district for the minimap (only the map is in the scene right now).
  const aerial = renderMapSnapshot(ctx);
  // Character portraits for the picker (rendered once from the real models).
  const character = new CharacterPanel(renderCharacterThumbs(ctx, models));
  ctx.camera.position.set(0, 40, 40);
  ctx.camera.lookAt(0, 0, 0);
  ctx.render();
  loading.setProgress(1, 'Ready');

  if (import.meta.env.DEV) {
    // Exposed for the automated browser smoke test only; stripped from production builds.
    Object.assign(window, { __streetArenaStats: () => ({ ...ctx.stats }) });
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
    ctx.camera.position.set(Math.cos(menuAngle) * 48, 34, Math.sin(menuAngle) * 48);
    ctx.camera.lookAt(0, 0, 0);
    // The menu shows the district at the current (shared) time of day.
    lighting.update(timeOfDay(Date.now()), 0, 0);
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
  targets.onShareCode = (code) => {
    void shareLink(inviteLink(game?.roomId), `Hunt me in Volt District! My code: ${code}`);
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
  byId<HTMLButtonElement>('pause-share').addEventListener('click', () => {
    void shareLink(inviteLink(game?.roomId), 'Join my Volt District match!');
  });
  pause.onResume = () => setPaused(false);
  pause.onSettings = () => settingsPanel.open();
  pause.onLeave = leaveGame;
  settingsPanel.onClose = () => audio.play('click');

  input.onEscape = () => {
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
