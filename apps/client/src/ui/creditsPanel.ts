/**
 * Credits screen (main menu): the base asset packs plus every realistic asset in use from the
 * manifest, with title, author, license and a link (required for CC-BY). Built with DOM APIs only.
 */
import type { ManifestAsset } from '@street-arena/shared';
import { byId, clear, el, show } from './dom';

interface CreditRow {
  what: string;
  title: string;
  author: string;
  license: string;
  url: string;
}

const LICENSE_URL: Record<string, string> = {
  CC0: 'https://creativecommons.org/publicdomain/zero/1.0/',
  'CC-BY-3.0': 'https://creativecommons.org/licenses/by/3.0/',
  'CC-BY-4.0': 'https://creativecommons.org/licenses/by/4.0/',
};

const BASE: CreditRow[] = [
  {
    what: 'Characters, animations, weapons',
    title: 'Ultimate Modular Men / Women, Toon Shooter, Post-Apocalypse packs',
    author: 'Quaternius',
    license: 'CC0',
    url: 'https://quaternius.com',
  },
  {
    what: 'City, cars, street props',
    title: 'City Kit (Commercial, Roads, Suburban), Car Kit, Survival Kit',
    author: 'Kenney',
    license: 'CC0',
    url: 'https://kenney.nl',
  },
  {
    what: 'Ground textures',
    title: 'Asphalt, paving stones, tiles, concrete',
    author: 'ambientCG',
    license: 'CC0',
    url: 'https://ambientcg.com',
  },
];

const KIND_LABEL: Record<ManifestAsset['kind'], string> = {
  vehicle: 'Vehicle',
  character: 'Character',
  prop: 'Street prop',
};

/** Only https links are rendered as links. */
function safeUrl(u: string): string | null {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function link(text: string, href: string): HTMLElement {
  const safe = safeUrl(href);
  if (!safe) return el('span', { text });
  return el('a', { text, attrs: { href: safe, target: '_blank', rel: 'noopener noreferrer' } });
}

export class CreditsPanel {
  private readonly root = byId<HTMLDivElement>('credits-panel');
  onClose: () => void = () => {};

  constructor(realistic: readonly ManifestAsset[]) {
    const rows: CreditRow[] = [
      ...realistic.map((a) => ({
        what: `${KIND_LABEL[a.kind]} “${a.name}”`,
        title: a.credit.title,
        author: a.credit.author,
        license: a.credit.license,
        url: a.credit.url,
      })),
      ...BASE,
    ];
    const list = byId<HTMLUListElement>('credits-list');
    clear(list);
    for (const r of rows) {
      const lic = LICENSE_URL[r.license];
      list.appendChild(
        el('li', { class: 'credit-row' }, [
          el('div', { class: 'credit-what', text: r.what }),
          el('div', { class: 'credit-detail' }, [
            link(r.title, r.url),
            el('span', { text: ` by ${r.author} · ` }),
            lic
              ? link(r.license, lic)
              : el('span', { text: r.license === 'Mixamo' ? 'Mixamo (Adobe)' : r.license }),
          ]),
        ]),
      );
    }
    byId<HTMLButtonElement>('credits-close').addEventListener('click', () => this.close());
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(): void {
    show(this.root, true);
  }

  close(): void {
    if (!this.isOpen) return;
    show(this.root, false);
    this.onClose();
  }
}
