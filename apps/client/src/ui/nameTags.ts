/** Floating name tags (HTML overlay, positioned by projecting world positions). */
import * as THREE from 'three';
import { byId, el } from './dom';

interface Tag {
  node: HTMLDivElement;
  name: HTMLSpanElement;
  hp: HTMLDivElement;
}

const v = new THREE.Vector3();

export class NameTags {
  private readonly layer = byId<HTMLDivElement>('nametags');
  private readonly tags = new Map<string, Tag>();

  update(
    id: string,
    name: string,
    x: number,
    z: number,
    hpFraction: number,
    visible: boolean,
    isBot: boolean,
    camera: THREE.Camera,
    /** Feet height (players standing on cars). */
    y = 0,
  ): void {
    let tag = this.tags.get(id);
    if (!tag) {
      const nameEl = el('span', { class: 'tag-name' });
      const hp = el('div', { class: 'tag-hp-fill' });
      const node = el('div', { class: 'nametag' }, [nameEl, el('div', { class: 'tag-hp' }, [hp])]);
      this.layer.appendChild(node);
      tag = { node, name: nameEl, hp };
      this.tags.set(id, tag);
    }
    if (tag.name.textContent !== name) tag.name.textContent = name;
    tag.node.classList.toggle('bot', isBot);
    v.set(x, 2.25 + y, z).project(camera);
    const onScreen = visible && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
    tag.node.style.display = onScreen ? '' : 'none';
    if (!onScreen) return;
    const sx = ((v.x + 1) / 2) * window.innerWidth;
    const sy = ((1 - v.y) / 2) * window.innerHeight;
    tag.node.style.transform = `translate(-50%, -100%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    tag.hp.style.width = `${Math.round(Math.max(0, Math.min(1, hpFraction)) * 100)}%`;
  }

  remove(id: string): void {
    const tag = this.tags.get(id);
    if (tag) tag.node.remove();
    this.tags.delete(id);
  }

  clearAll(): void {
    for (const id of [...this.tags.keys()]) this.remove(id);
  }
}
