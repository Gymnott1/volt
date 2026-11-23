/**
 * Dev builds only: FPS / frame time / draw calls / triangles / texture memory, coloured against the
 * render budget (render/budget.ts). F3 shows / hides it. Never created in production builds.
 */
import { overBudget, RENDER_BUDGET } from '../render/budget';
import type { SceneContext } from '../render/scene';

export function mountDevOverlay(ctx: SceneContext): void {
  const box = document.createElement('div');
  box.className = 'dev-overlay';
  box.setAttribute('aria-hidden', 'true');
  document.body.appendChild(box);
  let visible = true;
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'F3') return;
    e.preventDefault();
    visible = !visible;
    box.style.display = visible ? '' : 'none';
  });
  const line = (label: string, value: string, bad: boolean): HTMLDivElement => {
    const d = document.createElement('div');
    d.textContent = `${label} ${value}`;
    if (bad) d.className = 'over';
    return d;
  };
  window.setInterval(() => {
    if (!visible) return;
    const s = ctx.stats;
    const over = overBudget({ triangles: s.triangles, drawCalls: s.calls, textureMB: s.textureMB });
    box.replaceChildren(
      line('FPS', `${s.fps}  (worst ${s.frameMs} ms)`, s.fps > 0 && s.fps < 30),
      line('draw calls', `${s.calls} / ${RENDER_BUDGET.drawCalls}`, s.calls > RENDER_BUDGET.drawCalls),
      line(
        'triangles',
        `${(s.triangles / 1000).toFixed(0)}k / ${RENDER_BUDGET.triangles / 1000}k`,
        s.triangles > RENDER_BUDGET.triangles,
      ),
      line(
        'textures',
        `${s.textureMB.toFixed(0)} / ${RENDER_BUDGET.textureMB} MB`,
        s.textureMB > RENDER_BUDGET.textureMB,
      ),
      line('budget', over.length === 0 ? 'ok' : 'OVER', over.length > 0),
    );
  }, 500);
}
