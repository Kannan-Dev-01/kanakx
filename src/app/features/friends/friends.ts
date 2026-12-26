import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StateService } from '../../core/data/state.service';
import { SheetService } from '../../shared/sheet.service';
import { Avatar } from '../../shared/components/avatar';
import * as calc from '../../core/domain/calc';

@Component({
  selector: 'kx-friends',
  imports: [RouterLink, Avatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './friends.html',
  styleUrl: './friends.css',
})
export class Friends {
  protected readonly state = inject(StateService);
  private readonly sheet = inject(SheetService);

  protected readonly s = computed(() => this.state.summary());

  protected readonly rows = computed(() =>
    this.state.friends().map((f) => {
      const t = this.s().friends[f.id] ?? { owesMe: 0, iOwe: 0, received: 0, paid: 0, net: 0 };
      const all = calc.friendBalanceAllTime(this.state.state(), f.id);
      return {
        id: f.id, name: f.name, color: f.color,
        owesMe: t.owesMe, iOwe: t.iOwe, received: t.received, paid: t.paid, net: t.net,
        allNet: all.net,
        active: !!(t.owesMe || t.iOwe || t.received || t.paid),
        status: Math.abs(t.net) < 0.005 ? 'All settled' : t.net > 0 ? `${f.name} owes you` : `You owe ${f.name}`,
      };
    }),
  );

  protected readonly active = computed(() => this.rows().filter((r) => r.active));

  protected readonly totalAllTime = computed(() =>
    calc.round2(this.rows().reduce((a, r) => a + r.allNet, 0)),
  );

  protected readonly totals = computed(() => {
    const a = this.active();
    return {
      received: calc.round2(a.reduce((x, r) => x + r.received, 0)),
      paid: calc.round2(a.reduce((x, r) => x + r.paid, 0)),
    };
  });

  protected addFriend(): void { this.sheet.open({ kind: 'friend' }); }
  protected recordPayment(): void { this.sheet.openAdd('settlement'); }
}
