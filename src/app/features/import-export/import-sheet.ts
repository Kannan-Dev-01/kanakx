import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { StateService } from '../../core/data/state.service';
import { SheetService } from '../../shared/sheet.service';
import { FileService } from '../../core/platform/file.service';
import * as backup from '../../core/data/backup/backup';
import { Envelope, EncryptedEnvelope, MergePlan, ValidationReport } from '../../core/data/backup/backup';

type Step = 'pick' | 'password' | 'review' | 'done';

const MESSAGES: Record<backup.BackupErrorCode, string> = {
  empty: 'That file is empty.',
  'bad-json': 'That file is not valid JSON — it may be damaged or only partly saved.',
  'not-kanakx': 'That does not look like a KanakX backup or a KanakX CSV export.',
  'no-header': 'That CSV has no "Date" column, so KanakX cannot tell what the rows mean.',
  'no-crypto': 'This device cannot decrypt files.',
  'bad-password': 'Wrong password — nothing was imported.',
  read: 'The file could not be read.',
};

@Component({
  selector: 'kx-import-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './import-sheet.html',
  styleUrl: './import-export.css',
})
export class ImportSheet {
  protected readonly state = inject(StateService);
  private readonly sheet = inject(SheetService);
  private readonly files = inject(FileService);

  protected readonly step = signal<Step>('pick');
  protected readonly fileName = signal('');
  protected readonly isCsv = signal(false);
  protected readonly wasEncrypted = signal(false);
  protected readonly password = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly mode = signal<'merge' | 'replace'>('merge');
  protected readonly keepDuplicates = signal(false);
  protected readonly overwriteBudgets = signal(false);
  protected readonly importSettings = signal(true);

  private envelope: Envelope | null = null;
  private encrypted: EncryptedEnvelope | null = null;
  protected readonly report = signal<ValidationReport | null>(null);
  protected readonly appliedPlan = signal<MergePlan | null>(null);

  protected readonly fileInfo = computed(() => {
    const parts: string[] = [];
    if (this.isCsv()) parts.push('CSV import');
    else parts.push('Schema v' + (this.envelope?.schema ?? 1) + (this.wasEncrypted() ? ' · encrypted' : ''));
    const at = this.envelope?.exportedAt;
    if (at) {
      const d = new Date(at);
      if (!isNaN(d.getTime())) parts.push('exported ' + d.toLocaleString('en-IN'));
    }
    if (this.report()?.integrity === 'ok') parts.push('checksum verified');
    return parts.join(' · ');
  });

  protected readonly counts = computed(() => {
    const c = this.report()?.counts ?? {};
    return [
      ['Expenses', c['expenses'] ?? 0],
      ['Income', c['incomes'] ?? 0],
      ['Settlements', c['settlements'] ?? 0],
      ['Friends', c['friends'] ?? 0],
      ['Categories', (c['categories'] ?? 0) + (c['sources'] ?? 0)],
      ['Budgets', c['budgets'] ?? 0],
    ] as [string, number][];
  });

  protected readonly plan = computed<MergePlan | null>(() => {
    const rep = this.report();
    if (!rep) return null;
    return backup.plan(this.state.state(), rep.state, this.mode(), {
      keepDuplicates: this.keepDuplicates(),
      overwriteBudgets: this.overwriteBudgets(),
      importSettings: this.importSettings(),
    });
  });

  protected readonly extraText = computed(() => {
    const p = this.plan();
    if (!p) return '';
    const bits: string[] = [];
    if (p.newFriends) bits.push(`${p.newFriends} new friend${p.newFriends === 1 ? '' : 's'}`);
    if (p.newCategories) bits.push(`${p.newCategories} new categor${p.newCategories === 1 ? 'y' : 'ies'}`);
    return bits.length ? bits.join(' · ') : 'No new people or categories';
  });

  protected readonly issuesShown = computed(() => this.report()?.issues.slice(0, 8) ?? []);
  protected readonly moreIssues = computed(() => Math.max(0, (this.report()?.issues.length ?? 0) - 8));

  protected readonly issueSummary = computed(() => {
    const r = this.report();
    if (!r) return '';
    const bits: string[] = [];
    if (r.errors) bits.push(`${r.errors} record${r.errors === 1 ? '' : 's'} skipped`);
    if (r.warnings) bits.push(`${r.warnings} thing${r.warnings === 1 ? '' : 's'} repaired`);
    return bits.join(' · ') + ' — see details';
  });

  protected readonly doneText = computed(() => {
    const p = this.appliedPlan();
    if (!p) return '';
    return p.mode === 'replace'
      ? `${p.added} record${p.added === 1 ? '' : 's'} imported`
      : `${p.added} added, ${p.updated} updated`;
  });

  protected readonly doneSub = computed(() => {
    const p = this.appliedPlan();
    if (!p) return '';
    if (p.mode === 'replace') return 'Everything stored before was replaced.';
    const bits: string[] = [];
    if (p.duplicates) bits.push(`${p.duplicates} duplicate${p.duplicates === 1 ? '' : 's'} skipped`);
    if (p.newFriends) bits.push(`${p.newFriends} new friend${p.newFriends === 1 ? '' : 's'}`);
    if (p.newCategories) bits.push(`${p.newCategories} new categor${p.newCategories === 1 ? 'y' : 'ies'}`);
    return bits.join(' · ') || 'Nothing else changed.';
  });

  protected close(): void { this.sheet.close(); }

  /* ---------- step 1: pick ---------- */
  protected async pick(): Promise<void> {
    if (this.busy()) return;
    this.error.set('');
    this.busy.set(true);
    try {
      const picked = await this.files.pickTextFile();
      if (!picked) return;
      if (!picked.text) { this.error.set('That file could not be read, or it is over 25 MB.'); return; }
      this.fileName.set(picked.name);
      this.readText(picked.text, picked.name);
    } finally {
      this.busy.set(false);
    }
  }

  /** Also handles a file dropped onto the sheet. */
  protected async onDrop(ev: DragEvent): Promise<void> {
    ev.preventDefault();
    const file = ev.dataTransfer?.files?.[0];
    if (!file) return;
    this.fileName.set(file.name);
    try {
      this.readText(await file.text(), file.name);
    } catch {
      this.error.set(MESSAGES.read);
    }
  }

  private readText(text: string, name: string): void {
    try {
      const parsed = backup.parseText(text, name);
      this.isCsv.set(!!(parsed as { csv?: boolean }).csv);
      if (parsed.encrypted) {
        this.encrypted = parsed.envelope;
        this.wasEncrypted.set(true);
        this.envelope = null;
        this.step.set('password');
        return;
      }
      this.envelope = parsed.envelope;
      this.wasEncrypted.set(false);
      this.report.set(backup.validate(parsed.envelope));
      this.step.set('review');
    } catch (e) {
      const code = (e as backup.BackupError)?.code ?? 'read';
      this.error.set(MESSAGES[code] ?? MESSAGES.read);
    }
  }

  /* ---------- step 2: password ---------- */
  protected async unlock(): Promise<void> {
    if (!this.encrypted || this.busy()) return;
    const pw = this.password();
    if (!pw) { this.error.set(MESSAGES['bad-password']); return; }
    this.busy.set(true);
    this.error.set('');
    try {
      const inner = await backup.decrypt(this.encrypted, pw);
      this.envelope = inner;
      this.report.set(backup.validate(inner));
      this.step.set('review');
    } catch (e) {
      const code = (e as backup.BackupError)?.code ?? 'bad-password';
      this.error.set(MESSAGES[code] ?? MESSAGES['bad-password']);
    } finally {
      this.busy.set(false);
    }
  }

  /* ---------- step 3: apply ---------- */
  protected async apply(): Promise<void> {
    const p = this.plan();
    if (!p) return;
    if (p.mode === 'replace') {
      const ok = await this.sheet.confirm({
        title: 'Replace everything?',
        text: `Your ${p.removed} stored record${p.removed === 1 ? '' : 's'} will be deleted and replaced with this file. You can undo this right after, but not later.`,
        action: 'Replace',
      });
      if (!ok) return;
    }
    this.state.undoSnapshot = JSON.parse(JSON.stringify(this.state.state()));
    this.state.replaceAll(p.result);
    this.appliedPlan.set(p);
    this.step.set('done');
  }

  protected undo(): void {
    const snap = this.state.undoSnapshot;
    if (!snap) return;
    this.state.replaceAll(snap);
    this.state.undoSnapshot = null;
    this.sheet.toast('Import undone', 'refresh');
    this.sheet.close();
  }

  protected startOver(): void {
    this.envelope = null;
    this.encrypted = null;
    this.report.set(null);
    this.password.set('');
    this.error.set('');
    this.wasEncrypted.set(false);
    this.isCsv.set(false);
    this.step.set('pick');
  }
}
