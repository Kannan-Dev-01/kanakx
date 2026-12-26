import {
  ChangeDetectionStrategy, Component, ElementRef, computed, effect,
  inject, input, output, signal, viewChildren,
} from '@angular/core';
import * as calc from '../../core/domain/calc';
import { nowTime } from '../../core/domain/models';

export type WhenMode = 'date' | 'time';

const ITEM = 44; // px per wheel row — must match the stylesheet

/**
 * Branded date and time pickers.
 *
 * The platform's own pickers are used nowhere in the app: they look
 * different on every OEM and cannot be themed reliably, which left the
 * "When" row looking like two foreign dialogs. These match the app.
 */
@Component({
  selector: 'kx-when-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './when-picker.html',
  styleUrl: './when-picker.css',
})
export class WhenPicker {
  readonly mode = input.required<WhenMode>();
  /** 'YYYY-MM-DD' for date mode, 'HH:MM' for time mode. */
  readonly value = input.required<string>();
  readonly picked = output<string>();
  readonly cancelled = output<void>();

  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly wheels = viewChildren<ElementRef<HTMLElement>>('wheel');

  /* ---------- time state ---------- */
  protected readonly hour12 = signal(12);     // 1–12
  protected readonly minute = signal(0);      // 0–59
  protected readonly pm = signal(false);

  protected readonly hours = Array.from({ length: 12 }, (_, i) => i + 1);
  protected readonly minutes = Array.from({ length: 60 }, (_, i) => i);

  protected readonly timeLabel = computed(() => {
    const h = String(this.hour12()).padStart(2, '0');
    const m = String(this.minute()).padStart(2, '0');
    return `${h}:${m}`;
  });

  /* ---------- date state ---------- */
  protected readonly cursor = signal(calc.today());   // any day in the shown month
  protected readonly selected = signal(calc.today());

  protected readonly weekdays = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  protected readonly monthLabel = computed(() => calc.fmtMonth(this.cursor().slice(0, 7)));

  protected readonly grid = computed(() => {
    const [y, m] = this.cursor().split('-').map(Number);
    const first = new Date(y, m - 1, 1).getDay();      // 0 = Sunday
    const days = calc.daysInMonth(y, m);
    const today = calc.today();
    const cells: { key: string; day: number | null; iso: string; isToday: boolean; isSelected: boolean; future: boolean }[] = [];
    for (let i = 0; i < first; i++) cells.push({ key: 'pad' + i, day: null, iso: '', isToday: false, isSelected: false, future: false });
    for (let d = 1; d <= days; d++) {
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ key: iso, day: d, iso, isToday: iso === today, isSelected: iso === this.selected(), future: iso > today });
    }
    return cells;
  });

  protected readonly selectedLabel = computed(() =>
    calc.fmtDate(this.selected(), { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }),
  );

  constructor() {
    // seed from the incoming value whenever the picker is opened
    effect(() => {
      const v = this.value();
      const mode = this.mode();
      if (mode === 'time') {
        const t = calc.normalizeTime(v) || nowTime();
        const [h, m] = t.split(':').map(Number);
        this.pm.set(h >= 12);
        this.hour12.set(h % 12 === 0 ? 12 : h % 12);
        this.minute.set(m);
        setTimeout(() => this.syncWheels(), 0);
      } else {
        const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : calc.today();
        this.selected.set(d);
        this.cursor.set(d);
      }
    });
  }

  /* ---------- wheels ---------- */
  private syncWheels(): void {
    const els = this.wheels();
    if (els.length < 2) return;
    els[0].nativeElement.scrollTop = (this.hour12() - 1) * ITEM;
    els[1].nativeElement.scrollTop = this.minute() * ITEM;
  }

  private scrollTimer: ReturnType<typeof setTimeout> | null = null;

  protected onWheelScroll(which: 'hour' | 'minute', el: EventTarget | null): void {
    const target = el as HTMLElement | null;
    if (!target) return;
    if (this.scrollTimer) clearTimeout(this.scrollTimer);
    // settle first, then commit — reading mid-fling gives the wrong row
    this.scrollTimer = setTimeout(() => {
      const index = Math.round(target.scrollTop / ITEM);
      if (which === 'hour') this.hour12.set(Math.min(12, Math.max(1, index + 1)));
      else this.minute.set(Math.min(59, Math.max(0, index)));
    }, 90);
  }

  protected tapHour(h: number): void {
    this.hour12.set(h);
    const el = this.wheels()[0]?.nativeElement;
    el?.scrollTo({ top: (h - 1) * ITEM, behavior: 'smooth' });
  }
  protected tapMinute(m: number): void {
    this.minute.set(m);
    const el = this.wheels()[1]?.nativeElement;
    el?.scrollTo({ top: m * ITEM, behavior: 'smooth' });
  }

  protected setNow(): void {
    const [h, m] = nowTime().split(':').map(Number);
    this.pm.set(h >= 12);
    this.hour12.set(h % 12 === 0 ? 12 : h % 12);
    this.minute.set(m);
    this.syncWheels();
  }

  /* ---------- date ---------- */
  protected shiftMonth(n: number): void {
    this.cursor.set(calc.addMonths(this.cursor(), n));
  }
  protected pickDay(iso: string): void {
    if (!iso) return;
    this.selected.set(iso);
  }
  protected setToday(): void {
    this.selected.set(calc.today());
    this.cursor.set(calc.today());
  }
  protected setYesterday(): void {
    const y = calc.addDays(calc.today(), -1);
    this.selected.set(y);
    this.cursor.set(y);
  }

  /* ---------- commit ---------- */
  protected confirm(): void {
    if (this.mode() === 'time') {
      const h24 = this.pm() ? (this.hour12() % 12) + 12 : this.hour12() % 12;
      this.picked.emit(`${String(h24).padStart(2, '0')}:${String(this.minute()).padStart(2, '0')}`);
    } else {
      this.picked.emit(this.selected());
    }
  }
  protected cancel(): void {
    this.cancelled.emit();
  }
}
