/** Entry point: loading screen → main menu → game session. */
import './styles.css';
import { AudioEngine } from './audio/audio';
import { InputController } from './input/input';
import { ApiError, loginGuest } from './net/api';
import { joinArena } from './net/connection';
import { loadAssets } from './render/assets';
import { buildMap } from './render/mapBuilder';
import { SceneContext } from './render/scene';
import { Game } from './game/Game';
import { byId } from './ui/dom';
import { Hud } from './ui/hud';
import { LoadingScreen } from './ui/loading';
import { MainMenu } from './ui/menu';
import { NameTags } from './ui/nameTags';

async function boot(): Promise<void> {
  const loading = new LoadingScreen();
  loading.setProgress(0.05, 'Starting engine…');

  const canvas = byId<HTMLCanvasElement>('game-canvas');
  const ctx = new SceneContext(canvas);
  ctx.applySettings({ shadows: true, pixelRatio: 2 });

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
  const audio = new AudioEngine();
  let game: Game | null = null;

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
    menu.show(message);
    cancelAnimationFrame(menuRaf);
    menuRaf = requestAnimationFrame(menuLoop);
  };

  menu.onPlay = (name) => {
    audio.unlock();
    audio.play('click');
    menu.setBusy(true);
    void (async () => {
      try {
        const session = await loginGuest(name);
        const room = await joinArena(session.token);
        cancelAnimationFrame(menuRaf);
        menu.hide();
        audio.startAmbient();
        game = new Game(ctx, models, room, input, hud, tags, audio, {
          onExit: (reason) => {
            game = null;
            showMenu(reason ?? undefined);
          },
        });
        game.start();
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.message
            : err instanceof Error && err.message
              ? err.message
              : 'Could not join.';
        menu.setBusy(false);
        menu.setError(msg);
      }
    })();
  };

  input.onEscape = () => {
    if (game) {
      const g = game;
      game = null;
      void g.leave().then(() => showMenu());
    }
  };

  loading.hide();
  showMenu();
}

boot().catch((err: unknown) => {
  console.error(err);
  const label = document.getElementById('loading-label');
  if (label) label.textContent = 'Failed to start. Please reload the page.';
});
