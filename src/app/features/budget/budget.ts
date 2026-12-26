import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { StateService } from '../../core/data/state.service';
import { SheetService } from '../../shared/sheet.service';
import * as calc from '../../core/domain/calc';
import { BudgetScope } from '../../core/domain/models';

@Component({
  selector: 'kx-budget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './budget.html',
  styleUrl: './budget.css',
})
export class Budget {
  protected readonly state = inject(StateService);
  private readonly sheet = inject(SheetService);

  /** The day the scope cards describe: the selected day, or today when inside the period. */
  private readonly focusDate = computed(() => {
    const r = this.state.range();
    const t = calc.today();
    if (r.mode === 'day') return r.start;
    return t >= r.start && t <= r.end ? t : r.start;
  });

  private spentIn(a: string, b: string): number {
    return calc.round2(
      this.state.state().expenses.filter((e) => e.date >= a && e.date <= b)
        .reduce((x, e) => x + calc.shares(e).myShare, 0),
    );
  }
  private monthEnd(mk: string): string {
    const [y, m] = mk.split('-').map(Number);
    return `${mk}-${String(calc.daysInMonth(y, m)).padStart(2, '0')}`;
  }

  protected readonly scopes = computed(() => {
    const iso = this.focusDate();
    const y = iso.slice(0, 4);
    const mk = iso.slice(0, 7);
    const st = this.state.state();
    const defs: { scope: BudgetScope; kind: string; key: string; period: string; spent: number }[] = [
      { scope: 'day', kind: 'Daily', key: iso, period: calc.dayLabel(iso), spent: this.spentIn(iso, iso) },
      { scope: 'month', kind: 'Monthly', key: mk, period: calc.fmtMonth(mk), spent: this.spentIn(`${mk}-01`, this.monthEnd(mk)) },
      { scope: 'year', kind: 'Yearly', key: y, period: y, spent: this.spentIn(`${y}-01-01`, `${y}-12-31`) },
    ];
    return defs.map((d) => {
      const info = calc.budgetInfo(st, d.scope, d.key);
      const pct = info.amount ? Math.min(100, (d.spent / info.amount) * 100) : 0;
      return {
        ...d, info, pct,
        over: !!info.amount && d.spent > info.amount,
        meter: !info.amount ? '' : d.spent > info.amount ? 'over' : pct >= 85 ? 'warn' : '',
        note: calc.budgetSourceText(info, d.scope),
        current: d.scope === this.state.filter().mode,
      };
    });
  });

  protected readonly months = computed(() => {
    const y = Number(this.focusDate().slice(0, 4));
    const st = this.state.state();
    return Array.from({ length: 12 }, (_, i) => {
      const mk = `${y}-${String(i + 1).padStart(2, '0')}`;
      const info = calc.budgetInfo(st, 'month', mk);
      const spent = this.spentIn(`${mk}-01`, this.monthEnd(mk));
      const income = calc.round2(
        st.incomes.filter((e) => e.date >= `${mk}-01` && e.date <= this.monthEnd(mk)).reduce((a, e) => a + e.amount, 0),
      );
      return {
        mk, label: calc.MONTHS[i], info, spent, income,
        pct: info.amount ? Math.min(100, (spent / info.amount) * 100) : 0,
        over: !!info.amount && spent > info.amount,
      };
    });
  });

  protected readonly days = computed(() => {
    const iso = this.focusDate();
    const mk = iso.slice(0, 7);
    const [y, m] = mk.split('-').map(Number);
    const st = this.state.state();
    const t = calc.today();
    return Array.from({ length: calc.daysInMonth(y, m) }, (_, i) => {
      const dk = `${mk}-${String(i + 1).padStart(2, '0')}`;
      const info = calc.budgetInfo(st, 'day', dk);
      const spent = this.spentIn(dk, dk);
      return {
        dk, day: i + 1, weekday: calc.fmtDate(dk, { weekday: 'short' }), info, spent,
        pct: info.amount ? Math.min(100, (spent / info.amount) * 100) : 0,
        over: !!info.amount && spent > info.amount,
        today: dk === t,
      };
    }).filter((d) => d.spent > 0 || d.info.source === 'custom' || d.today || d.dk === iso);
  });

  protected readonly defaults = computed(() => this.state.state().settings.budgetDefaults);
  protected readonly year = computed(() => this.focusDate().slice(0, 4));
  protected readonly monthLabel = computed(() => calc.fmtMonth(this.focusDate().slice(0, 7)));

  protected edit(scope: BudgetScope, key: string): void {
    this.sheet.open({ kind: 'budget', scope, key });
  }
  protected setDefault(scope: BudgetScope, value: string): void {
    this.state.setBudgetDefault(scope, Number(value) || 0);
  }
}
