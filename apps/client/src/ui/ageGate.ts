/**
 * Age confirmation: one international rating (MIN_AGE+, everywhere). The server checks the answer;
 * only an "age verified" flag ends up in the session token — the birth date is never stored.
 */
import { MIN_AGE } from '@street-arena/shared';
import { DateOfBirth } from './components/dateOfBirth';
import { byId, show } from './dom';

export interface AgeAnswer {
  birthDate: string;
}

export class AgeGate {
  private readonly root = byId<HTMLDivElement>('age-gate');
  private readonly birth = DateOfBirth.mount(byId('age-birth'));
  private readonly error = byId<HTMLDivElement>('age-error');
  private resolve: ((a: AgeAnswer | null) => void) | null = null;

  constructor() {
    byId<HTMLParagraphElement>('age-note').textContent =
      `Volt District is rated ${MIN_AGE}+. Please confirm your date of birth.`;
    this.birth.onChange = () => {
      this.error.textContent = '';
    };
    byId<HTMLFormElement>('age-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const birthDate = this.birth.value;
      if (!birthDate) {
        this.error.textContent = 'Please choose your day, month and year of birth.';
        return;
      }
      this.finish({ birthDate });
    });
    byId<HTMLButtonElement>('age-cancel').addEventListener('click', () => this.finish(null));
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
