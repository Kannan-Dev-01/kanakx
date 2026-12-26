import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StateService } from '../../core/data/state.service';
import { SheetService } from '../../shared/sheet.service';
import { Donut, DonutItem } from '../../shared/charts/donut';
import { Columns } from '../../shared/charts/columns';
import { TxList } from '../../shared/components/tx-list';
import { Avatar } from '../../shared/components/avatar';
import * as calc from '../../core/domain/calc';

@Component({
  selector: 'kx-dashboard',
  imports: [RouterLink, Donut, Columns, TxList, Avatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
})
export class Dashboard {
  protected readonly state = inject(StateService);
  private readonly sheet = inject(SheetService);

  protected readonly s = computed(() => this.state.summary());
  protected readonly money = (n: number) => this.state.money(n, 0);
  protected readonly moneyExact = (n: number) => this.state.money(n);
  protected readonly fmtFn = computed(() => (n: number) => this.state.money(n));
  protected readonly shortFn = computed(() => (n: number) => compact(n, this.state.symbol));

  protected readonly isDemo = computed(() => this.state.state().settings.demo);

  protected readonly pct = computed(() => {
    const s = this.s();
    return s.budget ? Math.min(100, (s.spent / s.budget) * 100) : 0;
  });
  protected readonly over = computed(() => !!this.s().budget && this.s().spent > this.s().budget);
  protected readonly meterClass = computed(() => (this.over() ? 'over' : this.pct() >= 85 ? 'warn' : ''));
  protected readonly budgetNote = computed(() => calc.budgetSourceText(this.s().budgetInfo, this.s().range.mode as 'day' | 'month' | 'year'));

  protected readonly donutItems = computed<DonutItem[]>(() =>
    this.s().categoryList.map((c) => ({
      key: c.id,
      name: c.cat.name,
      icon: c.cat.icon,
      value: c.amount,
      color: c.cat.color > 0 && c.cat.color <= 8 ? `var(--c${c.cat.color})` : 'var(--neutral-slice)',
    })),
  );

  protected readonly series = computed(() => calc.series(this.s()));
  protected readonly chartTitle = computed(() => {
    const k = this.series().kind;
    return k === 'daily' ? 'Daily spending' : k === 'monthly' ? 'Income vs spending' : 'Spending by category';
  });

  protected readonly recent = computed(() => calc.feed(this.s()).slice(0, 8));

  protected readonly settleLines = computed(() =>
    Object.values(this.s().friends)
      .filter((f) => f.owesMe || f.iOwe || f.received || f.paid)
      .sort((a, b) => Math.abs(b.net) - Math.abs(a.net))
      .map((f) => {
        const friend = this.state.friend(f.id);
        return {
          id: f.id,
          name: friend.name,
          color: friend.color,
          net: f.net,
          settled: Math.abs(f.net) < 0.005,
          owed: f.net > 0,
          amount: this.state.money(Math.abs(f.net)),
        };
      }),
  );

  protected startFresh(): void {
    void (async () => {
      const ok = await this.sheet.confirm({
        title: 'Start fresh?',
        text: 'The sample records will be removed. Your categories stay, so you can start recording right away.',
        action: 'Start fresh',
        danger: false,
      });
      if (ok) {
        this.state.clearAll(true);
        this.sheet.toast('Ready when you are');
      }
    })();
  }
}

function compact(n: number, symbol: string): string {
  const v = Math.abs(n);
  if (v >= 1e7) return symbol + (n / 1e7).toFixed(1).replace(/\.0$/, '') + 'Cr';
  if (v >= 1e5) return symbol + (n / 1e5).toFixed(1).replace(/\.0$/, '') + 'L';
  if (v >= 1000) return symbol + (n / 1000).toFixed(v >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'K';
  return symbol + Math.round(n);
}
