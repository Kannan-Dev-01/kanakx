import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { StateService } from '../../core/data/state.service';
import { SheetService } from '../sheet.service';
import { CatIcon } from './cat-icon';
import * as calc from '../../core/domain/calc';
import { FeedRow } from '../../core/domain/calc';
import { Expense, Income, PAYMENT_TYPES, Settlement } from '../../core/domain/models';

interface Line {
  id: string;
  time: string;
  kind: 'expense' | 'income' | 'settlement';
  icon: string;
  iconClass: string;
  tint: string;
  title: string;
  pills: { text: string; cls: string }[];
  amount: string;
  amountClass: string;
  sub: string;
}

@Component({
  selector: 'kx-tx-list',
  imports: [CatIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!groups().length) {
      <div class="empty">
        <span class="big">{{ emptyIcon() }}</span>
        <b>{{ emptyTitle() }}</b>
        <span>{{ emptyText() }}</span>
      </div>
    } @else {
      <div class="tx-list">
        @for (g of groups(); track g.date) {
          <div>
            <div class="tx-date">
              <span>{{ g.label }}</span>
              @if (g.spent) { <span class="num">−{{ g.spent }}</span> }
            </div>
            @for (l of g.lines; track l.id) {
              <button class="tx" type="button" (click)="edit(l)">
                <span class="tx-ic" [class]="l.iconClass">
                  @if (l.tint) { <i [style.background]="l.tint"></i> }
                  @if (l.kind === 'settlement') {
                    <svg><use href="#i-swap" /></svg>
                  } @else {
                    <kx-cat-icon [icon]="l.icon" />
                  }
                </span>
                <span class="tx-body">
                  <span class="tx-title">{{ l.title }}</span>
                  <span class="tx-meta">
                    @if (l.time) { <span class="tx-time">{{ l.time }}</span> }
                    @for (p of l.pills; track p.text) {
                      <span class="pill" [class]="p.cls">{{ p.text }}</span>
                    }
                  </span>
                </span>
                <span class="tx-amt">
                  <b [class]="l.amountClass">{{ l.amount }}</b>
                  <small>{{ l.sub }}</small>
                </span>
              </button>
            }
          </div>
        }
      </div>
    }
  `,
})
export class TxList {
  readonly rows = input.required<FeedRow[]>();
  readonly emptyIcon = input<string>('🗒️');
  readonly emptyTitle = input<string>('No transactions yet');
  readonly emptyText = input<string>('Tap + to record one.');

  private readonly state = inject(StateService);
  private readonly sheet = inject(SheetService);

  protected readonly groups = computed(() => {
    const out: { date: string; label: string; spent: string; lines: Line[] }[] = [];
    for (const r of this.rows()) {
      const last = out[out.length - 1];
      const line = this.toLine(r);
      if (last && last.date === r.date) last.lines.push(line);
      else out.push({ date: r.date, label: calc.dayLabel(r.date), spent: '', lines: [line] });
    }
    for (const g of out) {
      const spent = this.rows()
        .filter((r) => r.date === g.date && r.kind === 'expense')
        .reduce((a, r) => a + calc.shares(r.rec as Expense).myShare, 0);
      g.spent = spent ? this.state.money(calc.round2(spent)) : '';
    }
    return out;
  });

  private toLine(r: FeedRow): Line {
    const money = (n: number) => this.state.money(n);
    if (r.kind === 'income') {
      const rec = r.rec as Income;
      const src = this.state.source(rec.sourceId);
      return {
        id: rec.id, time: calc.fmtTime(rec.time), kind: 'income', icon: src.icon, iconClass: 'income', tint: '',
        title: rec.description || src.name,
        pills: [{ text: src.name, cls: '' }],
        amount: '+' + money(rec.amount), amountClass: 'pos', sub: 'Income',
      };
    }
    if (r.kind === 'settlement') {
      const rec = r.rec as Settlement;
      const f = this.state.friend(rec.friendId);
      const toMe = rec.direction === 'toMe';
      return {
        id: rec.id, time: calc.fmtTime(rec.time), kind: 'settlement', icon: '', iconClass: 'settle', tint: '',
        title: toMe ? `${f.name} paid you` : `You paid ${f.name}`,
        pills: [{ text: 'Settlement', cls: '' }],
        amount: (toMe ? '+' : '−') + money(rec.amount),
        amountClass: toMe ? 'pos' : '', sub: toMe ? 'Received' : 'Paid',
      };
    }
    const rec = r.rec as Expense;
    const cat = this.state.category(rec.categoryId);
    const sh = calc.shares(rec);
    const friendPaid = rec.paidBy && rec.paidBy !== 'me';
    const pills = [
      { text: cat.name, cls: '' },
      { text: PAYMENT_TYPES.find((p) => p.id === rec.paymentType)?.label ?? 'Other', cls: '' },
    ];
    if (friendPaid) {
      pills.push({ text: `${this.state.friend(rec.paidBy).name} paid · you owe ${money(sh.myShare)}`, cls: 'owe' });
    } else if (sh.paidForFriends > 0) {
      const names = Object.keys(sh.friendsOwe).map((id) => this.state.friend(id).name).join(', ');
      pills.push({ text: `${names} owe ${money(sh.paidForFriends)}`, cls: 'owed' });
    }
    return {
      id: rec.id, time: calc.fmtTime(rec.time), kind: 'expense', icon: cat.icon, iconClass: '',
      tint: cat.color > 0 && cat.color <= 8 ? `var(--c${cat.color})` : 'var(--neutral-slice)',
      title: rec.description || cat.name,
      pills,
      amount: '−' + money(sh.myShare), amountClass: '',
      sub: sh.involvesFriends && sh.myShare !== rec.amount
        ? `of ${money(rec.amount)} total`
        : calc.fmtDate(rec.date, { day: 'numeric', month: 'short' }),
    };
  }

  protected edit(l: Line): void {
    const rec = this.state.find(l.kind, l.id);
    if (rec) this.sheet.openAdd(l.kind, rec);
  }
}
