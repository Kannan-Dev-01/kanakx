/**
 * Sheets, dialogs and toasts.
 *
 * On a phone these present as bottom sheets (thumb-reachable); on wider
 * screens as centred dialogs. One service so any screen can open one
 * without wiring a parent component.
 */
import { Injectable, signal } from '@angular/core';
import { Expense, Income, Settlement } from '../core/domain/models';

export type SheetKind =
  | { kind: 'add'; tab: 'expense' | 'income' | 'settlement'; record?: Expense | Income | Settlement }
  | { kind: 'menu'; items: { id: string; label: string; icon: string }[] }
  | { kind: 'friend'; id?: string }
  | { kind: 'category'; type: 'expense' | 'income'; id?: string }
  | { kind: 'budget'; scope: 'day' | 'month' | 'year'; key: string }
  | { kind: 'import' }
  | { kind: 'export' };

export interface Toast {
  id: number;
  text: string;
  icon: string;
}

export interface ConfirmRequest {
  title: string;
  text: string;
  action: string;
  danger: boolean;
  resolve: (ok: boolean) => void;
}

@Injectable({ providedIn: 'root' })
export class SheetService {
  readonly current = signal<SheetKind | null>(null);
  readonly toasts = signal<Toast[]>([]);
  readonly confirmRequest = signal<ConfirmRequest | null>(null);
  /** Pre-fill for the settlement tab, set by "Settle up". Consumed once. */
  settleHint: { friendId: string; direction: 'toMe' | 'toFriend'; amount: number } | null = null;
  private toastId = 0;

  open(sheet: SheetKind): void {
    this.current.set(sheet);
  }
  close(): void {
    this.current.set(null);
  }

  openAdd(tab: 'expense' | 'income' | 'settlement', record?: Expense | Income | Settlement): void {
    this.open({ kind: 'add', tab, record });
  }
  openMenu(items: { id: string; label: string; icon: string }[]): void {
    this.open({ kind: 'menu', items });
  }

  toast(text: string, icon = 'check'): void {
    const t: Toast = { id: ++this.toastId, text, icon };
    this.toasts.update((list) => [...list, t]);
    setTimeout(() => this.toasts.update((list) => list.filter((x) => x.id !== t.id)), 2400);
  }

  confirm(opts: { title: string; text: string; action?: string; danger?: boolean }): Promise<boolean> {
    return new Promise((resolve) => {
      this.confirmRequest.set({
        title: opts.title,
        text: opts.text,
        action: opts.action ?? 'Delete',
        danger: opts.danger ?? true,
        resolve,
      });
    });
  }

  answerConfirm(ok: boolean): void {
    const req = this.confirmRequest();
    this.confirmRequest.set(null);
    req?.resolve(ok);
  }
}
