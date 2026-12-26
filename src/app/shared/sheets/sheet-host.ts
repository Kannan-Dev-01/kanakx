import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { StateService } from '../../core/data/state.service';
import { SheetService } from '../sheet.service';
import { CatIcon } from '../components/cat-icon';
import { Avatar } from '../components/avatar';
import { WhenPicker, WhenMode } from '../components/when-picker';
import { ImportSheet } from '../../features/import-export/import-sheet';
import { ExportSheet } from '../../features/import-export/export-sheet';
import * as calc from '../../core/domain/calc';
import {
  Expense, ILLUSTRATED_ICONS, Income, PAYMENT_TYPES, PaymentType, PersonId, Settlement,
  nowTime, uid,
} from '../../core/domain/models';

type Tab = 'expense' | 'income' | 'settlement';

@Component({
  selector: 'kx-sheet-host',
  imports: [CatIcon, Avatar, ImportSheet, ExportSheet, WhenPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sheet-host.html',
  styleUrl: './sheet-host.css',
})
export class SheetHost {
  protected readonly sheet = inject(SheetService);
  protected readonly state = inject(StateService);
  private readonly router = inject(Router);

  protected readonly PAYMENT_TYPES = PAYMENT_TYPES;
  protected readonly ILLUSTRATED = ILLUSTRATED_ICONS;
  protected readonly EMOJIS = ['🍔','🍕','☕','🍜','🛒','🛍️','👕','🚗','🚕','✈️','🚆','⛽','🏠','💡','📱','🎬','🎮','🎵','🎉','💊','🏥','💪','💇','🎁','📚','🎓','🐶','👶','🧾','💳','🏦','📈','💼','💻','🔁','🍻','🥗','🧳','🛠️','🎨'];
  protected readonly COLORS = [1, 2, 3, 4, 5, 6, 7, 8, 0];

  /* ---------- transaction form ---------- */
  protected readonly tab = signal<Tab>('expense');
  protected readonly editingId = signal<string | null>(null);
  protected readonly amount = signal('');
  protected readonly description = signal('');
  protected readonly date = signal(calc.today());
  protected readonly time = signal('');
  /** Which branded picker is open over the sheet, if any. */
  protected readonly whenPicker = signal<WhenMode | null>(null);
  protected readonly notes = signal('');
  protected readonly categoryId = signal('');
  protected readonly sourceId = signal('');
  protected readonly paymentType = signal<PaymentType>('upi');
  protected readonly isShared = signal(false);
  protected readonly paidBy = signal<PersonId>('me');
  protected readonly participants = signal<PersonId[]>(['me']);
  protected readonly splitMethod = signal<'equal' | 'custom'>('equal');
  protected readonly customSplits = signal<Record<string, string>>({});
  protected readonly friendId = signal('');
  protected readonly direction = signal<'toMe' | 'toFriend'>('toMe');
  protected readonly newFriendName = signal('');
  protected readonly error = signal('');

  /* ---------- friend / category / budget forms ---------- */
  protected readonly fieldName = signal('');
  protected readonly catIcon = signal('svg:receipt');
  protected readonly catColor = signal(1);
  protected readonly iconTab = signal<'ill' | 'emoji'>('ill');
  protected readonly budgetAmount = signal('');
  protected readonly makeDefault = signal(false);

  constructor() {
    // Seed the form whenever a sheet opens; untracked so writing the
    // form signals here never re-triggers this effect.
    effect(() => {
      const s = this.sheet.current();
      if (!s) return;
      untracked(() => {
        this.error.set('');
        if (s.kind === 'add') this.seedTransaction(s.tab, s.record);
        if (s.kind === 'friend') this.fieldName.set(s.id ? this.state.friend(s.id).name : '');
        if (s.kind === 'category') this.seedCategory(s.type, s.id);
        if (s.kind === 'budget') this.seedBudget(s.scope, s.key);
      });
    });
  }

  private seedTransaction(tab: Tab, record?: Expense | Income | Settlement): void {
    this.tab.set(tab);
    this.editingId.set(record?.id ?? null);
    const st = this.state.state();
    const f = this.state.filter();
    this.amount.set(record ? String(record.amount) : '');
    this.description.set((record as Expense)?.description ?? '');
    this.date.set(record?.date ?? (f.mode === 'day' ? f.date : calc.today()));
    // a new record defaults to now; an old one keeps whatever it has (often nothing)
    this.time.set(record ? calc.normalizeTime(record.time) : nowTime());
    this.notes.set(record?.notes ?? '');
    this.error.set('');

    if (tab === 'expense') {
      const e = record as Expense | undefined;
      this.categoryId.set(e?.categoryId ?? st.categories[0]?.id ?? 'other');
      this.paymentType.set(e?.paymentType ?? 'upi');
      const shared = !!(e && ((e.splits?.length ?? 0) > 0 || (e.paidBy && e.paidBy !== 'me')));
      this.isShared.set(shared);
      this.paidBy.set(e?.paidBy ?? 'me');
      this.participants.set(e?.splits?.length ? e.splits.map((x) => x.personId) : ['me']);
      const custom: Record<string, string> = {};
      let method: 'equal' | 'custom' = 'equal';
      if (e?.splits?.length) {
        const eq = calc.equalSplit(e.amount, e.splits.map((x) => x.personId));
        const same = eq.every((x, i) => Math.abs(x.amount - e.splits[i].amount) < 0.011);
        if (!same) { method = 'custom'; for (const sp of e.splits) custom[sp.personId] = String(sp.amount); }
      }
      this.splitMethod.set(method);
      this.customSplits.set(custom);
    }
    if (tab === 'income') {
      this.sourceId.set((record as Income)?.sourceId ?? st.sources[0]?.id ?? 'other-income');
    }
    if (tab === 'settlement') {
      const hint = this.sheet.settleHint;
      this.sheet.settleHint = null;
      const s = record as Settlement | undefined;
      this.friendId.set(s?.friendId ?? hint?.friendId ?? st.friends[0]?.id ?? '');
      this.direction.set(s?.direction ?? hint?.direction ?? 'toMe');
      if (!record && hint?.amount) this.amount.set(String(calc.round2(hint.amount)));
    }
  }

  private seedCategory(type: 'expense' | 'income', id?: string): void {
    const st = this.state.state();
    const list = type === 'income' ? st.sources : st.categories;
    const c = id ? list.find((x) => x.id === id) : undefined;
    this.fieldName.set(c?.name ?? '');
    this.catIcon.set(c?.icon ?? (type === 'income' ? 'svg:coins' : 'svg:receipt'));
    this.catColor.set(c?.color ?? (list.length % 8) + 1);
    this.iconTab.set(String(c?.icon ?? 'svg:').startsWith('svg:') ? 'ill' : 'emoji');
  }

  private seedBudget(scope: 'day' | 'month' | 'year', key: string): void {
    const info = calc.budgetInfo(this.state.state(), scope, key);
    this.budgetAmount.set(info.amount ? String(info.amount) : '');
    this.makeDefault.set(false);
  }

  /* ---------- derived ---------- */
  protected readonly people = computed<{ id: PersonId; label: string; color?: string }[]>(() => [
    { id: 'me', label: 'You' },
    ...this.state.friends().map((f) => ({ id: f.id as PersonId, label: f.name, color: f.color })),
  ]);

  protected readonly splitRows = computed(() => {
    const total = Number(this.amount()) || 0;
    const ids = this.participants();
    if (this.splitMethod() === 'equal') {
      return calc.equalSplit(total, ids).map((s) => ({
        id: s.personId, name: this.state.personName(String(s.personId)), amount: s.amount,
        value: String(s.amount), readonly: true,
        color: s.personId === 'me' ? '' : this.state.friend(String(s.personId)).color,
      }));
    }
    const custom = this.customSplits();
    return ids.map((id) => ({
      id, name: this.state.personName(String(id)),
      amount: Number(custom[String(id)]) || 0, value: custom[String(id)] ?? '',
      readonly: false, color: id === 'me' ? '' : this.state.friend(String(id)).color,
    }));
  });

  protected readonly allocated = computed(() => calc.round2(this.splitRows().reduce((a, r) => a + r.amount, 0)));
  protected readonly leftover = computed(() => calc.round2((Number(this.amount()) || 0) - this.allocated()));
  protected readonly balanced = computed(() => Math.abs(this.leftover()) < 0.011);

  protected readonly splitSummary = computed(() => {
    const rows = this.splitRows();
    const mine = rows.find((r) => r.id === 'me');
    if (this.paidBy() !== 'me') {
      const payer = this.state.personName(String(this.paidBy()));
      return mine && mine.amount > 0
        ? `You owe ${payer} ${this.state.money(mine.amount)}. Only your share counts as your expense.`
        : `You are not in this split, so it will not change your balance with ${payer}.`;
    }
    const others = rows.filter((r) => r.id !== 'me');
    return others.length
      ? others.map((r) => `${r.name} owes you ${this.state.money(r.amount)}`).join(' · ')
      : 'Add a friend to the split to track what they owe you.';
  });

  protected readonly settleHintText = computed(() => {
    const id = this.friendId();
    if (!id) return '';
    const b = calc.friendBalanceAllTime(this.state.state(), id);
    const name = this.state.friend(id).name;
    return b.net > 0 ? `${name} currently owes you ${this.state.money(b.net)} overall.`
      : b.net < 0 ? `You currently owe ${name} ${this.state.money(-b.net)} overall.`
      : `You and ${name} are settled up.`;
  });

  protected readonly budgetTitle = computed(() => {
    const s = this.sheet.current();
    if (s?.kind !== 'budget') return '';
    return s.scope === 'day' ? 'Daily budget' : s.scope === 'year' ? 'Yearly budget' : 'Monthly budget';
  });
  protected readonly budgetPeriod = computed(() => {
    const s = this.sheet.current();
    if (s?.kind !== 'budget') return '';
    return s.scope === 'day' ? calc.fmtDate(s.key, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      : s.scope === 'year' ? s.key : calc.fmtMonth(s.key);
  });
  protected readonly budgetIsCustom = computed(() => {
    const s = this.sheet.current();
    return s?.kind === 'budget' && calc.budgetInfo(this.state.state(), s.scope, s.key).source === 'custom';
  });

  /* ---------- actions ---------- */
  protected close(): void { this.sheet.close(); }

  protected setTab(t: Tab): void { this.seedTransaction(t); }

  /** Stamp the current date and time — for "I'm paying right now". */
  protected setNow(): void {
    this.date.set(calc.today());
    this.time.set(nowTime());
  }

  /* ---------- date & time pickers ---------- */
  protected openWhen(mode: WhenMode): void { this.whenPicker.set(mode); }
  protected closeWhen(): void { this.whenPicker.set(null); }
  protected onWhenPicked(value: string): void {
    if (this.whenPicker() === 'time') this.time.set(value);
    else this.date.set(value);
    this.whenPicker.set(null);
  }

  /** What the two "When" buttons read. */
  protected readonly dateLabel = computed(() =>
    calc.fmtDate(this.date(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) || 'Pick a date');
  protected readonly timeLabel = computed(() => calc.fmtTime(this.time()) || 'Add a time');

  protected toggleParticipant(id: PersonId): void {
    this.participants.update((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  }

  protected setMethod(m: 'equal' | 'custom'): void {
    if (m === 'custom' && this.splitMethod() === 'equal') {
      const seeded: Record<string, string> = {};
      for (const s of calc.equalSplit(Number(this.amount()) || 0, this.participants())) {
        seeded[String(s.personId)] = String(s.amount);
      }
      this.customSplits.set(seeded);
    }
    this.splitMethod.set(m);
  }

  protected setCustom(id: PersonId, v: string): void {
    this.customSplits.update((m) => ({ ...m, [String(id)]: v }));
  }

  protected addFriendInline(): void {
    const name = this.newFriendName().trim();
    if (!name) return;
    const f = this.state.addFriend(name);
    this.participants.update((l) => [...l, f.id]);
    this.newFriendName.set('');
    this.sheet.toast(`${name} added`);
  }

  protected saveTransaction(): void {
    const t = this.tab();
    const amount = calc.round2(Number(this.amount()));
    if (!(amount > 0)) { this.error.set('Enter an amount greater than zero.'); return; }
    if (!this.date()) { this.error.set('Pick a date.'); return; }
    const id = this.editingId() ?? uid();
    const createdAt = new Date().toISOString();
    const time = calc.normalizeTime(this.time());

    if (t === 'income') {
      const rec: Income = {
        id, amount, date: this.date(), time, sourceId: this.sourceId(),
        description: this.description().trim() || this.state.source(this.sourceId()).name,
        notes: this.notes().trim(), createdAt,
      };
      this.state.upsert('income', rec);
      this.sheet.toast(this.editingId() ? 'Income updated' : 'Income added');
      this.close();
      return;
    }

    if (t === 'settlement') {
      if (!this.friendId()) { this.error.set('Add a friend first.'); return; }
      const rec: Settlement = {
        id, amount, date: this.date(), time, friendId: this.friendId(),
        direction: this.direction(), notes: this.notes().trim(), createdAt,
      };
      this.state.upsert('settlement', rec);
      this.sheet.toast(this.editingId() ? 'Settlement updated' : 'Payment recorded');
      this.close();
      return;
    }

    if (!this.description().trim()) { this.error.set('Add a short description so you remember what this was.'); return; }
    let splits: { personId: PersonId; amount: number }[] = [];
    let paidBy: PersonId = 'me';
    if (this.isShared()) {
      paidBy = this.paidBy();
      const ids = this.participants();
      if (!ids.length) { this.error.set('Choose who shares this expense.'); return; }
      if (paidBy === 'me' && ids.every((p) => p === 'me')) {
        this.error.set('Add at least one friend to the split, or turn off sharing.');
        return;
      }
      splits = this.splitMethod() === 'equal'
        ? calc.equalSplit(amount, ids)
        : ids.map((pid) => ({ personId: pid, amount: calc.round2(Number(this.customSplits()[String(pid)]) || 0) }));
      const allocated = calc.round2(splits.reduce((a, s) => a + s.amount, 0));
      if (Math.abs(allocated - amount) > 0.011) {
        this.error.set(`Split amounts add up to ${this.state.money(allocated)}, but the expense is ${this.state.money(amount)}.`);
        return;
      }
    }
    const rec: Expense = {
      id, amount, description: this.description().trim(), date: this.date(), time,
      categoryId: this.categoryId(), paymentType: this.paymentType(),
      notes: this.notes().trim(), paidBy, splits, createdAt,
    };
    this.state.upsert('expense', rec);
    this.sheet.toast(this.editingId() ? 'Expense updated' : 'Expense added');
    this.close();
  }

  protected async deleteTransaction(): Promise<void> {
    const id = this.editingId();
    if (!id) return;
    const t = this.tab();
    const ok = await this.sheet.confirm({
      title: `Delete this ${t}?`,
      text: 'This record will be removed permanently.',
    });
    if (!ok) return;
    this.state.remove(t, id);
    this.sheet.toast('Deleted', 'trash');
    this.close();
  }

  protected saveFriend(): void {
    const s = this.sheet.current();
    if (s?.kind !== 'friend') return;
    const name = this.fieldName().trim();
    if (!name) { this.error.set('Give your friend a name.'); return; }
    if (s.id) { this.state.renameFriend(s.id, name); this.sheet.toast('Friend renamed'); }
    else { this.state.addFriend(name); this.sheet.toast(`${name} added`); }
    this.close();
  }

  protected saveCategory(): void {
    const s = this.sheet.current();
    if (s?.kind !== 'category') return;
    const name = this.fieldName().trim();
    if (!name) { this.error.set('Give it a name.'); return; }
    this.state.upsertCategory(s.type, {
      id: s.id ?? uid(), name, icon: this.catIcon(), color: this.catColor(),
    });
    this.sheet.toast(s.id ? 'Saved' : `${name} created`);
    this.close();
  }

  protected saveBudget(): void {
    const s = this.sheet.current();
    if (s?.kind !== 'budget') return;
    const v = calc.round2(Number(this.budgetAmount()));
    if (!(v >= 0)) { this.error.set('Enter a valid amount.'); return; }
    this.state.setBudget(s.key, v);
    if (this.makeDefault()) this.state.setBudgetDefault(s.scope, v);
    this.sheet.toast('Budget saved');
    this.close();
  }

  protected clearBudget(): void {
    const s = this.sheet.current();
    if (s?.kind !== 'budget') return;
    this.state.setBudget(s.key, null);
    this.sheet.toast('Custom budget removed');
    this.close();
  }

  protected goto(id: string): void {
    this.close();
    void this.router.navigate(['/' + id]);
  }

  protected tint(color: number): string {
    return color > 0 && color <= 8 ? `var(--c${color})` : 'var(--neutral-slice)';
  }
}
