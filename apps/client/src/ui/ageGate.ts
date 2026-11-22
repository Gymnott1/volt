/**
 * Age confirmation (15+ worldwide, 18+ in Kenya). The server checks the answer; only an
 * "age verified" flag ends up in the session token — the birth date is never stored.
 */
import { DEFAULT_MIN_AGE, MIN_AGE_BY_COUNTRY, minAgeFor } from '@street-arena/shared';
import { COUNTRY_CODES, countryName, guessCountry } from './countries';
import { byId, clear, el, show } from './dom';

export interface AgeAnswer {
  birthDate: string;
  country: string;
}

export class AgeGate {
  private readonly root = byId<HTMLDivElement>('age-gate');
  private readonly country = byId<HTMLSelectElement>('age-country');
  private readonly birth = byId<HTMLInputElement>('age-birth');
  private readonly note = byId<HTMLParagraphElement>('age-note');
  private readonly error = byId<HTMLDivElement>('age-error');
  private resolve: ((a: AgeAnswer | null) => void) | null = null;

  constructor() {
    const options = COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    clear(this.country);
    for (const o of options)
      this.country.appendChild(el('option', { text: o.name, attrs: { value: o.code } }));
    this.country.value = guessCountry();
    this.birth.max = new Date().toISOString().slice(0, 10);
    this.updateNote();
    this.country.addEventListener('change', () => this.updateNote());
    byId<HTMLFormElement>('age-form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!this.birth.value) {
        this.error.textContent = 'Please enter your date of birth.';
        return;
      }
      this.finish({ birthDate: this.birth.value, country: this.country.value });
    });
    byId<HTMLButtonElement>('age-cancel').addEventListener('click', () => this.finish(null));
  }

  private updateNote(): void {
    const min = minAgeFor(this.country.value);
    const strict = Object.keys(MIN_AGE_BY_COUNTRY)
      .map((c) => `${MIN_AGE_BY_COUNTRY[c]}+ in ${countryName(c)}`)
      .join(', ');
    this.note.textContent = `You must be ${min} or older to play here (${DEFAULT_MIN_AGE}+ worldwide, ${strict}).`;
  }

  private finish(answer: AgeAnswer | null): void {
    show(this.root, false);
    // Don't leave keyboard focus in a hidden form field (it would swallow game keys).
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const r = this.resolve;
    this.resolve = null;
    r?.(answer);
  }

  /** Shows the gate; resolves with the answer, or null if the player backs out. */
  ask(message?: string): Promise<AgeAnswer | null> {
    this.error.textContent = message ?? '';
    show(this.root, true);
    return new Promise((resolve) => {
      this.resolve = resolve;
    });
  }
}
