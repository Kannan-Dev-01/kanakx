import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { StateService } from '../../core/data/state.service';
import { SheetService } from '../../shared/sheet.service';
import { CatIcon } from '../../shared/components/cat-icon';

@Component({
  selector: 'kx-categories',
  imports: [CatIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './categories.html',
  styles: [`
    .cat-grid { display: grid; grid-template-columns: 1fr; gap: 10px; }
    @media (min-width: 560px) { .cat-grid { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); } }
    .cat-card { display: flex; align-items: center; gap: 12px; padding: 13px; }
    .cat-ic { width: 46px; height: 46px; border-radius: 14px; display: grid; place-items: center;
              position: relative; flex: none; font-size: 22px; }
    .cat-ic i { position: absolute; inset: 0; border-radius: 14px; opacity: .2; }
    .cat-ic kx-cat-icon { position: relative; }
    .cat-ic ::ng-deep svg.ill { width: 30px; height: 30px; }
    .cat-body { flex: 1; min-width: 0; }
    .cat-name { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cat-sub { font-size: 12px; color: var(--ink-3); }
    .acts { display: flex; gap: 2px; }
  `],
})
export class Categories {
  protected readonly state = inject(StateService);
  private readonly sheet = inject(SheetService);

  protected readonly s = computed(() => this.state.summary());

  protected readonly expenseCats = computed(() =>
    this.state.state().categories.map((c) => ({
      ...c,
      spent: this.s().byCategory[c.id] ?? 0,
      tint: c.color > 0 && c.color <= 8 ? `var(--c${c.color})` : 'var(--neutral-slice)',
    })),
  );

  protected readonly incomeSources = computed(() => {
    const by: Record<string, number> = {};
    for (const i of this.s().incomes) by[i.sourceId] = (by[i.sourceId] ?? 0) + i.amount;
    return this.state.state().sources.map((c) => ({
      ...c,
      spent: by[c.id] ?? 0,
      tint: c.color > 0 && c.color <= 8 ? `var(--c${c.color})` : 'var(--neutral-slice)',
    }));
  });

  protected add(type: 'expense' | 'income'): void { this.sheet.open({ kind: 'category', type }); }
  protected edit(type: 'expense' | 'income', id: string): void { this.sheet.open({ kind: 'category', type, id }); }

  protected async remove(type: 'expense' | 'income', id: string): Promise<void> {
    const st = this.state.state();
    const list = type === 'income' ? st.sources : st.categories;
    const c = list.find((x) => x.id === id);
    if (!c) return;
    if (list.length <= 1) { this.sheet.toast('Keep at least one category', 'info'); return; }
    const used = type === 'income'
      ? st.incomes.filter((i) => i.sourceId === id).length
      : st.expenses.filter((e) => e.categoryId === id).length;
    const fallback = list.find((x) => x.id !== id)!;
    const ok = await this.sheet.confirm({
      title: `Delete "${c.name}"?`,
      text: used ? `${used} record${used === 1 ? '' : 's'} use this. They will move to "${fallback.name}".`
                 : 'No records use this yet.',
    });
    if (!ok) return;
    this.state.deleteCategory(type, id);
    this.sheet.toast('Deleted', 'trash');
  }
}
