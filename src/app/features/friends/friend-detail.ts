import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { StateService } from '../../core/data/state.service';
import { SheetService } from '../../shared/sheet.service';
import { Avatar } from '../../shared/components/avatar';
import { TxList } from '../../shared/components/tx-list';
import * as calc from '../../core/domain/calc';
import { Expense, Settlement } from '../../core/domain/models';

@Component({
  selector: 'kx-friend-detail',
  imports: [RouterLink, Avatar, TxList],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './friend-detail.html',
  styleUrl: './friends.css',
})
export class FriendDetail {
  /** bound from the :id route param */
  readonly id = input.required<string>();

  protected readonly state = inject(StateService);
  private readonly sheet = inject(SheetService);
  private readonly router = inject(Router);

  protected readonly friend = computed(() => this.state.friend(this.id()));
  protected readonly s = computed(() => this.state.summary());
  protected readonly t = computed(
    () => this.s().friends[this.id()] ?? { id: this.id(), owesMe: 0, iOwe: 0, received: 0, paid: 0, count: 0, net: 0 },
  );
  protected readonly allTime = computed(() => calc.friendBalanceAllTime(this.state.state(), this.id()));

  protected readonly rows = computed(() =>
    calc.feed(this.s()).filter(
      (r) =>
        (r.kind === 'expense' &&
          ((r.rec as Expense).paidBy === this.id() ||
            ((r.rec as Expense).splits ?? []).some((x) => x.personId === this.id()))) ||
        (r.kind === 'settlement' && (r.rec as Settlement).friendId === this.id()),
    ),
  );

  protected settle(): void {
    const net = this.allTime().net;
    this.sheet.open({ kind: 'add', tab: 'settlement' });
    // the sheet reads this hint to pre-fill the friend and direction
    this.sheet.settleHint = { friendId: this.id(), direction: net >= 0 ? 'toMe' : 'toFriend', amount: Math.abs(net) };
  }

  protected rename(): void { this.sheet.open({ kind: 'friend', id: this.id() }); }

  protected async remove(): Promise<void> {
    const f = this.friend();
    const used =
      this.state.state().expenses.filter(
        (e) => e.paidBy === f.id || (e.splits ?? []).some((s) => s.personId === f.id),
      ).length + this.state.state().settlements.filter((s) => s.friendId === f.id).length;
    const ok = await this.sheet.confirm({
      title: `Remove ${f.name}?`,
      text: used
        ? `${f.name} appears in ${used} record${used === 1 ? '' : 's'}. Those records stay, but their shares will no longer be tracked against anyone.`
        : `${f.name} has no shared records.`,
      action: 'Remove',
    });
    if (!ok) return;
    this.state.deleteFriend(f.id);
    this.sheet.toast(`${f.name} removed`, 'trash');
    void this.router.navigate(['/friends']);
  }
}
