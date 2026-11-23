/**
 * Age confirmation (15+ worldwide, 18+ in Kenya). The server checks the answer; only an
 * "age verified" flag ends up in the session token — the birth date is never stored.
 */
import { DEFAULT_MIN_AGE, MIN_AGE_BY_COUNTRY, minAgeFor } from '@street-arena/shared';
import { COUNTRY_CODES, countryName, guessCountry } from './countries';
import { DateOfBirth } from './components/dateOfBirth';
import { Select } from './components/select';
import { byId, show } from './dom';

export interface AgeAnswer {
  birthDate: string;
  country: string;
}

export class AgeGate {
  private readonly root = byId<HTMLDivElement>('age-gate');
  private readonly country: Select<string>;
  private readonly birth = DateOfBirth.mount(byId('age-birth'));
  private readonly note = byId<HTMLParagraphElement>('age-note');
  private readonly error = byId<HTMLDivElement>('age-error');
  private resolve: ((a: AgeAnswer | null) => void) | null = null;

  constructor() {
    const options = COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    this.country = Select.mount(byId('age-country'), {
      options: options.map((o) => ({ value: o.code, label: o.name })),
      value: guessCountry(),
      label: 'Country',
      searchable: true,
      onChange: () => this.updateNote(),
    });
    this.birth.onChange = () => {
      this.error.textContent = '';
    };
    this.updateNote();
    byId<HTMLFormElement>('age-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const birthDate = this.birth.value;
      if (!birthDate) {
        this.error.textContent = 'Please choose your day, month and year of birth.';
        return;
      }
      this.finish({ birthDate, country: this.country.value });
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
