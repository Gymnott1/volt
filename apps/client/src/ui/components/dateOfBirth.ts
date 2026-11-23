/** Date of birth picker: Day / Month / Year custom selects (no native date input). */
import { el } from '../dom';
import { Select, type SelectOption } from './select';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const pad = (n: number): string => String(n).padStart(2, '0');

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export class DateOfBirth {
  readonly el: HTMLDivElement;
  private readonly day: Select<string>;
  private readonly month: Select<string>;
  private readonly year: Select<string>;
  onChange: () => void = () => {};

  constructor(today: Date = new Date()) {
    const thisYear = today.getFullYear();
    const years: SelectOption<string>[] = [];
    for (let y = thisYear; y >= thisYear - 100; y -= 1) years.push({ value: String(y), label: String(y) });
    this.day = new Select({ options: this.dayOptions(31), value: '', label: 'Day', placeholder: 'Day' });
    this.month = new Select({
      options: MONTHS.map((m, i) => ({ value: pad(i + 1), label: m })),
      value: '',
      label: 'Month',
      placeholder: 'Month',
    });
    this.year = new Select({ options: years, value: '', label: 'Year', placeholder: 'Year' });
    const update = (): void => {
      this.syncDays();
      this.onChange();
    };
    this.day.onChange = update;
    this.month.onChange = update;
    this.year.onChange = update;
    this.el = el('div', { class: 'ui-dob', attrs: { role: 'group', 'aria-label': 'Date of birth' } }, [
      this.day.el,
      this.month.el,
      this.year.el,
    ]);
  }

  static mount(placeholder: HTMLElement): DateOfBirth {
    const d = new DateOfBirth();
    d.el.id = placeholder.id;
    placeholder.replaceWith(d.el);
    return d;
  }

  private dayOptions(n: number): SelectOption<string>[] {
    const out: SelectOption<string>[] = [];
    for (let d = 1; d <= n; d += 1) out.push({ value: pad(d), label: String(d) });
    return out;
  }

  /** Keeps the day list valid for the chosen month / year (e.g. no 31 February). */
  private syncDays(): void {
    const y = Number(this.year.value) || 2000;
    const m = Number(this.month.value) || 1;
    const n = daysIn(y, m);
    const day = Number(this.day.value) > n ? pad(n) : this.day.value;
    this.day.setOptions(this.dayOptions(n), day);
  }

  /** "YYYY-MM-DD", or null until all three parts are chosen. */
  get value(): string | null {
    if (!this.day.value || !this.month.value || !this.year.value) return null;
    return `${this.year.value}-${this.month.value}-${this.day.value}`;
  }

  focus(): void {
    this.day.focus();
  }
}
