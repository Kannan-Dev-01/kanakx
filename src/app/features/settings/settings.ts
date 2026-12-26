import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { StateService, ThemeChoice } from '../../core/data/state.service';
import { SheetService } from '../../shared/sheet.service';
import { StorageService } from '../../core/platform/storage.service';
import { NativeService } from '../../core/platform/native.service';
import { CURRENCIES, CurrencyCode } from '../../core/domain/models';

@Component({
  selector: 'kx-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings.html',
  styles: [`
    .rows { display: flex; flex-direction: column; gap: 16px; }
    .btn-row { display: flex; gap: 10px; flex-wrap: wrap; }
    .about { display: flex; gap: 12px; align-items: flex-start; }
    .about svg { color: var(--cyan); margin-top: 2px; }
    .credit {
      display: flex; align-items: center; gap: 13px; margin-top: 16px;
      padding: 14px 16px; border-radius: 15px;
      background: var(--grad-soft);
      border: 1px solid color-mix(in srgb, var(--cyan) 26%, transparent);
    }
    .credit-mark {
      width: 40px; height: 40px; border-radius: 13px; display: grid; place-items: center;
      background: var(--grad); color: #fff; flex: none; box-shadow: var(--glow);
    }
    .credit-mark svg { width: 21px; height: 21px; stroke-width: 2.1; }
    .credit-name { font-size: 14.5px; font-weight: 600; color: var(--ink-2); }
    .credit-name b { font-family: var(--font-display); font-weight: 700; color: var(--ink); font-size: 15.5px; }
    .credit-tag { font-size: 11.5px; color: var(--ink-3); letter-spacing: .04em; margin-top: 2px; }
  `],
})
export class Settings {
  protected readonly state = inject(StateService);
  private readonly sheet = inject(SheetService);
  private readonly storage = inject(StorageService);
  private readonly native = inject(NativeService);

  protected readonly currencies = Object.keys(CURRENCIES) as CurrencyCode[];
  protected readonly themes: ThemeChoice[] = ['system', 'light', 'dark'];
  protected readonly symbolOf = (c: CurrencyCode) => CURRENCIES[c].symbol;

  protected readonly counts = computed(() => {
    const s = this.state.state();
    return { e: s.expenses.length, i: s.incomes.length, s: s.settlements.length, f: s.friends.length };
  });
  protected readonly platform = computed(() => (this.storage.isNative ? 'this device' : 'this browser'));

  protected setName(v: string): void { this.state.patchSettings({ name: v }); }
  protected setCurrency(v: string): void { this.state.patchSettings({ currency: v as CurrencyCode }); }
  protected setTheme(t: ThemeChoice): void {
    this.state.theme.set(t);
    const resolved = t !== 'system' ? t
      : window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', resolved);
    void this.native.applyBars(resolved === 'dark');
  }

  protected exportData(): void { this.sheet.open({ kind: 'export' }); }
  protected importData(): void { this.sheet.open({ kind: 'import' }); }

  protected async loadSample(): Promise<void> {
    const ok = await this.sheet.confirm({
      title: 'Load sample data?',
      text: 'This replaces everything currently stored with example records. Export a backup first if you need your data.',
      action: 'Load samples', danger: false,
    });
    if (ok) { this.state.loadSample(); this.sheet.toast('Sample data loaded', 'sparkle'); }
  }

  protected async eraseAll(): Promise<void> {
    const ok = await this.sheet.confirm({
      title: 'Erase everything?',
      text: 'All expenses, income, settlements, friends and custom categories will be deleted. This cannot be undone.',
      action: 'Erase all',
    });
    if (ok) { this.state.clearAll(false); this.sheet.toast('Everything erased', 'trash'); }
  }
}
