import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { StateService } from '../../core/data/state.service';
import { SheetService } from '../../shared/sheet.service';
import { FileService } from '../../core/platform/file.service';
import * as backup from '../../core/data/backup/backup';
import {
  ExportDataset, ExportFilters, buildDataset, toCSV, toPDF, toPNG, toXLSX,
} from '../../core/data/backup/export-formats';
import * as calc from '../../core/domain/calc';

type Format = 'xlsx' | 'csv' | 'pdf' | 'png' | 'json';

@Component({
  selector: 'kx-export-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './export-sheet.html',
  styleUrl: './import-export.css',
})
export class ExportSheet {
  protected readonly state = inject(StateService);
  private readonly sheet = inject(SheetService);
  private readonly files = inject(FileService);

  protected readonly formats: { id: Format; label: string; sub: string; icon: string }[] = [
    { id: 'xlsx', label: 'Excel', sub: '.xlsx workbook', icon: 'sheet' },
    { id: 'csv', label: 'CSV', sub: 'plain table', icon: 'table' },
    { id: 'pdf', label: 'PDF', sub: 'report', icon: 'pdf' },
    { id: 'png', label: 'Image', sub: 'summary card', icon: 'image' },
    { id: 'json', label: 'Backup', sub: 'full JSON', icon: 'json' },
  ];

  protected readonly period = signal<ExportFilters['period']>('selected');
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly incExpenses = signal(true);
  protected readonly incIncome = signal(true);
  protected readonly incSettlements = signal(true);
  protected readonly show = signal<ExportFilters['show']>('all');
  protected readonly person = signal('all');
  protected readonly category = signal('all');
  protected readonly format = signal<Format>('xlsx');
  protected readonly encrypt = signal(false);
  protected readonly password = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly cryptoOk = backup.cryptoAvailable();
  protected readonly friends = computed(() => this.state.friends());
  protected readonly categories = computed(() => this.state.state().categories);
  protected readonly selectedLabel = computed(() => this.state.range().short);

  private readonly filters = computed<ExportFilters>(() => ({
    period: this.period(),
    from: this.from(),
    to: this.to(),
    expenses: this.incExpenses(),
    income: this.incIncome(),
    settlements: this.incSettlements(),
    show: this.show(),
    person: this.person(),
    category: this.category(),
  }));

  protected readonly dataset = computed<ExportDataset>(() =>
    buildDataset(
      this.state.state(),
      this.filters(),
      (r) => calc.summarize(this.state.state(), r),
      this.state.range(),
    ),
  );

  protected readonly note = computed(() => {
    const map: Record<Format, string> = {
      xlsx: 'Four sheets: Summary, Transactions, Categories and Friends. The writer is bundled in the app, so this works with no network.',
      csv: 'Opens in Excel, Numbers or Google Sheets, and KanakX can read it back.',
      pdf: 'A formatted report — summary, category breakdown, friend settlement and every transaction.',
      png: 'A tall summary card that is easy to share in a chat.',
      json: 'Everything — records, friends, categories and budgets — for restoring later with Import. Can be password-protected.',
    };
    return map[this.format()];
  });

  protected readonly canExport = computed(() => this.format() === 'json' || this.dataset().rows.length > 0);

  protected setPeriod(p: ExportFilters['period']): void { this.period.set(p); }
  protected setFormat(f: Format): void { this.format.set(f); this.error.set(''); }
  protected close(): void { this.sheet.close(); }

  protected async run(): Promise<void> {
    if (this.busy()) return;
    this.error.set('');
    this.busy.set(true);
    try {
      const ds = this.dataset();
      const money = (n: number) => this.state.money(n);
      const outcome = await this.render(ds, money);
      if (outcome === 'cancelled') { this.busy.set(false); return; }
      if (outcome === 'failed') { this.error.set('That file could not be saved. Try another format or free up some space.'); this.busy.set(false); return; }
      this.sheet.toast(this.files.isNative ? 'Export ready to save' : 'Exported', 'download');
      this.sheet.close();
    } catch (e) {
      const code = (e as backup.BackupError)?.code;
      this.error.set(
        code === 'no-crypto' ? 'This device cannot encrypt files.'
          : 'Something went wrong building that file. Try another format.',
      );
    } finally {
      this.busy.set(false);
    }
  }

  private async render(ds: ExportDataset, money: (n: number) => string) {
    const f = this.format();
    const base = ds.fileBase;

    if (f === 'json') {
      let envelope: backup.Envelope | backup.EncryptedEnvelope = backup.build(this.state.state());
      let name = `kanakx-backup-${calc.today()}.json`;
      if (this.encrypt()) {
        const pw = this.password();
        if (pw.length < 8) { this.error.set('Use a password of at least 8 characters.'); return 'cancelled' as const; }
        envelope = await backup.encrypt(envelope as backup.Envelope, pw);
        name = `kanakx-backup-${calc.today()}.encrypted.json`;
      }
      const json = JSON.stringify(envelope, null, this.encrypt() ? 0 : 2);
      return this.files.saveText(name, json, 'application/json', 'KanakX backup');
    }

    if (f === 'csv') {
      return this.files.saveText(`${base}.csv`, '\uFEFF' + toCSV(ds), 'text/csv;charset=utf-8', 'KanakX export');
    }
    if (f === 'xlsx') {
      const blob = await toXLSX(ds);
      return this.files.saveBinary(`${base}.xlsx`, blob, blob.type, 'KanakX export');
    }
    if (f === 'pdf') {
      const blob = await toPDF(ds, this.state.state().settings.currency);
      return this.files.saveBinary(`${base}.pdf`, blob, 'application/pdf', 'KanakX report');
    }
    const blob = await toPNG(ds, money, this.state.symbol);
    return this.files.saveBinary(`${base}.png`, blob, 'image/png', 'KanakX summary');
  }
}
