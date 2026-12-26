import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { StateService } from '../../core/data/state.service';
import { TxList } from '../../shared/components/tx-list';
import * as calc from '../../core/domain/calc';
import { Expense, Settlement } from '../../core/domain/models';

type KindFilter = 'all' | 'expense' | 'income' | 'friends' | 'settlement';

@Component({
  selector: 'kx-activity',
  imports: [TxList],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './activity.html',
  styles: [`
    .filters { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
    .search { position: relative; flex: 1; min-width: 180px; }
    .search svg { position: absolute; left: 13px; top: 50%; transform: translateY(-50%);
                  width: 18px; height: 18px; color: var(--ink-3); pointer-events: none; }
    .search .input { padding-left: 40px; }
    .filters select.input { width: auto; flex: 1; min-width: 130px; }
  `],
})
export class Activity {
  protected readonly state = inject(StateService);
  protected readonly q = signal('');
  protected readonly kind = signal<KindFilter>('all');
  protected readonly category = signal('all');
  protected readonly person = signal('all');

  protected readonly s = computed(() => this.state.summary());

  protected readonly rows = computed(() => {
    let rows = calc.feed(this.s());
    const k = this.kind();
    if (k !== 'all') {
      rows = rows.filter((r) =>
        k === 'friends'
          ? r.kind === 'expense' && calc.shares(r.rec as Expense).involvesFriends
          : r.kind === k,
      );
    }
    const cat = this.category();
    if (cat !== 'all') rows = rows.filter((r) => r.kind === 'expense' && (r.rec as Expense).categoryId === cat);
    const p = this.person();
    if (p !== 'all') {
      rows = rows.filter(
        (r) =>
          (r.kind === 'expense' &&
            ((r.rec as Expense).paidBy === p || ((r.rec as Expense).splits ?? []).some((x) => x.personId === p))) ||
          (r.kind === 'settlement' && (r.rec as Settlement).friendId === p),
      );
    }
    const query = this.q().trim().toLowerCase();
    if (query) {
      rows = rows.filter((r) => {
        const rec = r.rec as Expense;
        const extra =
          r.kind === 'expense'
            ? this.state.category(rec.categoryId).name
            : r.kind === 'income'
              ? this.state.source((r.rec as { sourceId: string }).sourceId).name
              : this.state.friend((r.rec as Settlement).friendId).name;
        return `${rec.description ?? ''} ${rec.notes ?? ''} ${extra}`.toLowerCase().includes(query);
      });
    }
    return rows;
  });

  protected readonly totals = computed(() => {
    const rows = this.rows();
    const spent = rows.filter((r) => r.kind === 'expense').reduce((a, r) => a + calc.shares(r.rec as Expense).myShare, 0);
    const income = rows.filter((r) => r.kind === 'income').reduce((a, r) => a + (r.rec.amount || 0), 0);
    return { spent: calc.round2(spent), income: calc.round2(income), count: rows.length };
  });

  protected setQ(v: string) { this.q.set(v); }
  protected setKind(v: string) { this.kind.set(v as KindFilter); }
  protected setCategory(v: string) { this.category.set(v); }
  protected setPerson(v: string) { this.person.set(v); }
}
