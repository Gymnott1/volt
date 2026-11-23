/**
 * Report dialog (main menu footer, pause menu): bug, cheater, idea or anything else. Validated
 * with the same zod schema as the server. When the server can't be reached the report is kept
 * locally (max QUEUE_MAX) and sent automatically when the connection is back.
 */
import {
  ReportRequestSchema,
  type ReportContext,
  type ReportKind,
  type ReportRequest,
} from '@street-arena/shared';
import { ApiError, sendReport } from '../net/api';
import { Segmented } from './components/segmented';
import { Select } from './components/select';
import { Toggle } from './components/toggle';
import { byId, show } from './dom';
import { toast } from './share';

export interface ReportEnv {
  /** Diagnostics snapshot (only attached when the toggle is on). */
  context(): ReportContext;
  /** Other human players in the current match (cheat reports), or [] in the menu. */
  players(): string[];
  /** Current match id, if in one. */
  roomId(): string | null;
}

const QUEUE_KEY = 'volt-district.report-queue';
const QUEUE_MAX = 5;
const OTHER = '__other__';

const PROMPT: Record<ReportKind, { label: string; placeholder: string }> = {
  bug: {
    label: 'What happened?',
    placeholder: 'What did you do, what did you expect, what happened instead?',
  },
  cheat: {
    label: 'What did they do?',
    placeholder: 'e.g. moved through walls, hit from impossible distances, never died…',
  },
  feature: { label: 'Your idea', placeholder: 'What would make Volt District better?' },
  other: { label: 'Your message', placeholder: 'Anything else you want the team to know.' },
};

function loadQueue(): ReportRequest[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((r) => {
      const p = ReportRequestSchema.safeParse(r);
      return p.success ? [p.data] : [];
    });
  } catch {
    return [];
  }
}

function saveQueue(q: ReportRequest[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-QUEUE_MAX)));
  } catch {
    // storage unavailable: the report is lost, the player was told it couldn't be sent
  }
}

export class ReportPanel {
  private readonly root = byId<HTMLDivElement>('report-panel');
  private readonly message = byId<HTMLTextAreaElement>('report-message');
  private readonly count = byId<HTMLSpanElement>('report-count');
  private readonly status = byId<HTMLParagraphElement>('report-status');
  private readonly sendBtn = byId<HTMLButtonElement>('report-send');
  private readonly suspectRow = byId<HTMLDivElement>('report-suspect-row');
  private readonly suspectName = byId<HTMLInputElement>('report-suspect-name');
  private readonly kind: Segmented<ReportKind>;
  private readonly suspect: Select<string>;
  private readonly diag: Toggle;
  private sending = false;
  onToggle: (open: boolean) => void = () => {};

  constructor(private readonly env: ReportEnv) {
    this.kind = new Segmented<ReportKind>({
      options: [
        { value: 'bug', label: 'Bug' },
        { value: 'cheat', label: 'Cheater' },
        { value: 'feature', label: 'Idea' },
        { value: 'other', label: 'Other' },
      ],
      value: 'bug',
      label: 'Report type',
      onChange: () => this.renderKind(),
    });
    byId('report-kind').replaceWith(this.kind.el);
    this.suspect = Select.mount(byId('report-suspect'), {
      options: [{ value: OTHER, label: 'Someone else (type the name)' }],
      value: OTHER,
      label: 'Player',
      searchable: true,
      onChange: () => this.renderSuspect(),
    });
    this.diag = Toggle.mount(byId('report-diag'), { checked: true, label: 'Attach diagnostics' });
    this.message.addEventListener('input', () => {
      this.count.textContent = `${this.message.value.length} / 1000`;
    });
    byId<HTMLFormElement>('report-form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.submit();
    });
    byId<HTMLButtonElement>('report-close').addEventListener('click', () => this.close());
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      }
      e.stopPropagation(); // typing never moves your player
    });
    window.addEventListener('online', () => void this.flush());
    void this.flush();
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  /** Opens the dialog, optionally on a kind (e.g. "cheat" from a player's context). */
  open(kind?: ReportKind): void {
    if (kind) this.kind.value = kind;
    const names = this.env.players();
    this.suspect.setOptions(
      [
        ...names.map((n) => ({ value: n, label: n })),
        { value: OTHER, label: 'Someone else (type the name)' },
      ],
      names[0] ?? OTHER,
    );
    this.status.textContent = '';
    this.renderKind();
    show(this.root, true);
    this.message.focus();
    this.onToggle(true);
  }

  close(): void {
    if (!this.isOpen) return;
    show(this.root, false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.onToggle(false);
  }

  private renderKind(): void {
    const k = this.kind.value;
    byId('report-message-label').textContent = PROMPT[k].label;
    this.message.placeholder = PROMPT[k].placeholder;
    show(this.suspectRow, k === 'cheat');
    this.renderSuspect();
  }

  private renderSuspect(): void {
    show(this.suspectName, this.suspect.value === OTHER);
  }

  private build(): ReportRequest | string {
    const kind = this.kind.value;
    const suspect =
      kind === 'cheat'
        ? this.suspect.value === OTHER
          ? this.suspectName.value.trim()
          : this.suspect.value
        : undefined;
    const roomId = this.env.roomId();
    const parsed = ReportRequestSchema.safeParse({
      kind,
      message: this.message.value,
      ...(suspect ? { suspect } : {}),
      ...(roomId ? { roomId } : {}),
      ...(this.diag.checked ? { context: this.env.context() } : {}),
    });
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      return field === 'suspect'
        ? 'Names use letters, numbers, spaces and _ only.'
        : 'Please describe it in 10–1000 characters.';
    }
    if (kind === 'cheat' && !suspect) return 'Who was cheating? Pick or type their name.';
    return parsed.data;
  }

  private async submit(): Promise<void> {
    if (this.sending) return;
    const report = this.build();
    if (typeof report === 'string') {
      this.status.textContent = report;
      return;
    }
    this.sending = true;
    this.sendBtn.disabled = true;
    this.status.textContent = 'Sending…';
    try {
      const res = await sendReport(report);
      this.done(`Thanks! Report #${res.ref} received.`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        // Offline / server unreachable: keep it and send later.
        saveQueue([...loadQueue(), report]);
        this.done("You're offline — the report is saved and will be sent when you're back online.");
      } else {
        this.status.textContent = err instanceof Error ? err.message : 'Could not send the report.';
      }
    } finally {
      this.sending = false;
      this.sendBtn.disabled = false;
    }
  }

  private done(text: string): void {
    this.message.value = '';
    this.suspectName.value = '';
    this.count.textContent = '0 / 1000';
    this.close();
    toast(text, 4500);
  }

  /** Sends reports saved while offline. */
  private async flush(): Promise<void> {
    const queue = loadQueue();
    if (queue.length === 0 || !navigator.onLine) return;
    const left: ReportRequest[] = [];
    for (const r of queue) {
      try {
        await sendReport(r);
      } catch (err) {
        // Keep it only if the server was unreachable (a rejected report would fail forever).
        if (err instanceof ApiError && err.status === 0) left.push(r);
      }
    }
    saveQueue(left);
    if (left.length < queue.length) toast(`Sent ${queue.length - left.length} saved report(s). Thank you!`);
  }
}
