/** Entry point: loading screen → main menu → game session (+ settings / Esc menu). */
import './styles.css';
import { AudioEngine } from './audio/audio';
import { Game } from './game/Game';
import { InputController } from './input/input';
import { GuestErrorCode } from '@street-arena/shared';
import { ApiError, loginGuest } from './net/api';
import { AgeGate } from './ui/ageGate';
import { joinArena } from './net/connection';
import { loadAssets } from './render/assets';
import { buildMap } from './render/mapBuilder';
import { SceneContext } from './render/scene';
import { byId, show } from './ui/dom';
import { Hud } from './ui/hud';
import { LoadingScreen } from './ui/loading';
import { MainMenu } from './ui/menu';
import { NameTags } from './ui/nameTags';
import { PauseMenu } from './ui/pauseMenu';
import { SettingsPanel, type Settings } from './ui/settings';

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
    ctx.applySettings({ shadows: s.shadows, pixelRatio: s.pixelRatio });
    audio.setVolumes({ master: s.masterVolume, sfx: s.sfxVolume });
    game?.setCameraShake(s.cameraShake);
  };
  applySettings(settingsPanel.current);
  settingsPanel.onChange = applySettings;

  const models = await loadAssets((f) =>
    loading.setProgress(0.05 + f * 0.8, `Loading assets… ${Math.round(f * 100)}%`),
  );
  loading.setProgress(0.9, 'Building the block…');
  ctx.scene.add(buildMap(models));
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
    const hint = byId<HTMLDivElement>('device-hint');
    hint.textContent =
      d === 'gamepad'
        ? 'Gamepad: LS move · RS aim · RT attack · LT sprint · A jump · B roll · L3 crouch · X use · Y swap · RB grenade · D-pad camera'
        : 'Shift sprint · Space jump · V roll · C crouch · F grenade · Q swap · Z/X rotate · wheel zoom · M map';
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
        return await loginGuest(name);
      } catch (err) {
        if (!(err instanceof ApiError) || err.code !== GuestErrorCode.AgeRequired) throw err;
      }
    }
    let message: string | undefined;
    for (;;) {
      const answer = await ageGate.ask(message);
      if (!answer) return null;
      try {
        const session = await loginGuest(name, answer);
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
    ctx.render();
    menuRaf = requestAnimationFrame(menuLoop);
  };

  const showMenu = (message?: string): void => {
    pause.setOpen(false);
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
        const room = await joinArena(session.token);
        cancelAnimationFrame(menuRaf);
        menu.hide();
        audio.startAmbient();
        game = new Game(ctx, models, room, input, hud, tags, audio, {
          onExit: (reason) => {
            game = null;
            setPaused(false);
            showMenu(reason ?? undefined);
          },
        });
        game.setCameraShake(settingsPanel.current.cameraShake);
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
  pause.onResume = () => setPaused(false);
  pause.onSettings = () => settingsPanel.open();
  pause.onLeave = leaveGame;
  settingsPanel.onClose = () => audio.play('click');

  input.onEscape = () => {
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
