/**
 * The app's single source of truth.
 *
 * Signals over NgRx: the domain is a record list plus pure functions,
 * so every view is a computed() over one state signal.
 */
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  BudgetScope, Category, Expense, Friend, Income, IsoDate, KanakState,
  Settlement, defaultState, uid,
} from '../domain/models';
import * as calc from '../domain/calc';
import { StorageService } from '../platform/storage.service';
import { sampleState } from './sample-data';

const KEY = 'kanakx.state.v1';
const UI_KEY = 'kanakx.ui.v1';

export type ThemeChoice = 'system' | 'light' | 'dark';

export interface PeriodFilter {
  mode: BudgetScope;
  date: IsoDate;
}

@Injectable({ providedIn: 'root' })
export class StateService {
  private readonly storage = inject(StorageService);

  /** The whole dataset. */
  readonly state = signal<KanakState>(defaultState());
  /** Selected period — drives every screen. */
  readonly filter = signal<PeriodFilter>({ mode: 'month', date: calc.today() });
  readonly theme = signal<ThemeChoice>('system');
  readonly ready = signal(false);

  /** Snapshot taken before an import, so it can be undone once. */
  undoSnapshot: KanakState | null = null;

  readonly range = computed(() => calc.periodRange(this.filter().mode, this.filter().date));
  readonly summary = computed(() => calc.summarize(this.state(), this.range()));
  readonly friends = computed(() => [...this.state().friends].sort((a, b) => a.name.localeCompare(b.name)));

  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // persist whenever the data changes (after the first load)
    effect(() => {
      const s = this.state();
      if (!this.ready()) return;
      if (this.saveTimer) clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        void this.storage.set(KEY, JSON.stringify(s));
      }, 250);
    });
    effect(() => {
      const t = this.theme();
      if (!this.ready()) return;
      void this.storage.set(UI_KEY, JSON.stringify({ theme: t, mode: this.filter().mode }));
    });
  }

  async load(): Promise<void> {
    const raw = await this.storage.get(KEY);
    if (raw) {
      try {
        this.state.set(this.normalize(JSON.parse(raw)));
      } catch {
        this.state.set(sampleState());
      }
    } else {
      // first run: show the app working rather than an empty shell
      this.state.set(sampleState());
    }
    const ui = await this.storage.get(UI_KEY);
    if (ui) {
      try {
        const parsed = JSON.parse(ui) as { theme?: ThemeChoice; mode?: BudgetScope };
        if (parsed.theme) this.theme.set(parsed.theme);
        if (parsed.mode) this.filter.update((f) => ({ ...f, mode: parsed.mode! }));
      } catch {
        /* ignore */
      }
    }
    this.ready.set(true);
  }

  normalize(raw: Partial<KanakState>): KanakState {
    const d = defaultState();
    const out: KanakState = { ...d, ...raw } as KanakState;
    out.settings = { ...d.settings, ...(raw.settings ?? {}) };
    const bd = (raw.settings?.budgetDefaults ?? {}) as Partial<KanakState['settings']['budgetDefaults']>;
    out.settings.budgetDefaults = {
      day: Number(bd.day) || 0,
      month: bd.month !== undefined ? Number(bd.month) || 0 : d.settings.budgetDefaults.month,
      year: Number(bd.year) || 0,
    };
    out.budgets = raw.budgets ?? {};
    for (const k of ['categories', 'sources', 'friends', 'expenses', 'incomes', 'settlements'] as const) {
      if (!Array.isArray(out[k])) (out[k] as unknown) = d[k];
    }
    return out;
  }

  /* ---------- period ---------- */
  setMode(mode: BudgetScope): void {
    this.filter.update((f) => {
      let date = f.date;
      if (mode === 'month') date = date.slice(0, 8) + '01';
      if (mode === 'year') date = date.slice(0, 4) + '-01-01';
      if (mode === 'day' && calc.monthKey(date) === calc.monthKey(calc.today())) date = calc.today();
      return { mode, date };
    });
    void this.storage.set(UI_KEY, JSON.stringify({ theme: this.theme(), mode }));
  }
  shift(n: number): void {
    this.filter.update((f) => ({ ...f, date: calc.shiftPeriod(f.mode, f.date, n) }));
  }
  goToday(): void {
    this.filter.update((f) => ({ ...f, date: calc.today() }));
  }
  setDate(date: IsoDate): void {
    this.filter.update((f) => ({ ...f, date }));
  }

  /* ---------- records ---------- */
  private list<T>(kind: 'expense' | 'income' | 'settlement'): keyof KanakState {
    return kind === 'income' ? 'incomes' : kind === 'settlement' ? 'settlements' : 'expenses';
  }

  upsert(kind: 'expense' | 'income' | 'settlement', rec: Expense | Income | Settlement): void {
    const key = this.list(kind) as 'expenses' | 'incomes' | 'settlements';
    this.state.update((s) => {
      const arr = [...(s[key] as (Expense | Income | Settlement)[])];
      const i = arr.findIndex((r) => r.id === rec.id);
      if (i >= 0) arr[i] = rec;
      else arr.push(rec);
      return { ...s, [key]: arr } as KanakState;
    });
  }

  remove(kind: 'expense' | 'income' | 'settlement', id: string): void {
    const key = this.list(kind) as 'expenses' | 'incomes' | 'settlements';
    this.state.update((s) => ({
      ...s,
      [key]: (s[key] as { id: string }[]).filter((r) => r.id !== id),
    }) as KanakState);
  }

  find(kind: 'expense' | 'income' | 'settlement', id: string): Expense | Income | Settlement | undefined {
    const key = this.list(kind) as 'expenses' | 'incomes' | 'settlements';
    return (this.state()[key] as (Expense | Income | Settlement)[]).find((r) => r.id === id);
  }

  /* ---------- friends ---------- */
  addFriend(name: string): Friend {
    const f: Friend = {
      id: uid(),
      name: name.trim(),
      color: ['#22c9f5', '#1975fc', '#a855f7', '#e976fc', '#14b8a6', '#f59e0b', '#ef4444', '#8b5cf6'][
        this.state().friends.length % 8
      ],
    };
    this.state.update((s) => ({ ...s, friends: [...s.friends, f] }));
    return f;
  }
  renameFriend(id: string, name: string): void {
    this.state.update((s) => ({ ...s, friends: s.friends.map((f) => (f.id === id ? { ...f, name } : f)) }));
  }
  deleteFriend(id: string): void {
    this.state.update((s) => ({ ...s, friends: s.friends.filter((f) => f.id !== id) }));
  }
  friend(id: string): Friend {
    return this.state().friends.find((f) => f.id === id) ?? { id, name: 'Unknown', color: '#6b7a99' };
  }
  personName(id: string): string {
    return id === 'me' ? 'You' : this.friend(id).name;
  }

  /* ---------- categories ---------- */
  category(id: string): Category {
    return this.state().categories.find((c) => c.id === id) ?? { id, name: 'Uncategorised', icon: 'svg:receipt', color: 0 };
  }
  source(id: string): Category {
    return this.state().sources.find((c) => c.id === id) ?? { id, name: 'Other', icon: 'svg:coins', color: 0 };
  }
  upsertCategory(kind: 'expense' | 'income', cat: Category): void {
    const key = kind === 'income' ? 'sources' : 'categories';
    this.state.update((s) => {
      const arr = [...s[key]];
      const i = arr.findIndex((c) => c.id === cat.id);
      if (i >= 0) arr[i] = cat;
      else arr.push(cat);
      return { ...s, [key]: arr };
    });
  }
  deleteCategory(kind: 'expense' | 'income', id: string): void {
    const key = kind === 'income' ? 'sources' : 'categories';
    this.state.update((s) => {
      const remaining = s[key].filter((c) => c.id !== id);
      if (!remaining.length) return s;
      const fallback = remaining[0].id;
      if (kind === 'income') {
        return {
          ...s,
          sources: remaining,
          incomes: s.incomes.map((i) => (i.sourceId === id ? { ...i, sourceId: fallback } : i)),
        };
      }
      return {
        ...s,
        categories: remaining,
        expenses: s.expenses.map((e) => (e.categoryId === id ? { ...e, categoryId: fallback } : e)),
      };
    });
  }

  /* ---------- budgets & settings ---------- */
  setBudget(key: string, amount: number | null): void {
    this.state.update((s) => {
      const budgets = { ...s.budgets };
      if (amount === null) delete budgets[key];
      else budgets[key] = calc.round2(amount);
      return { ...s, budgets };
    });
  }
  setBudgetDefault(scope: BudgetScope, amount: number): void {
    this.state.update((s) => ({
      ...s,
      settings: { ...s.settings, budgetDefaults: { ...s.settings.budgetDefaults, [scope]: calc.round2(amount) } },
    }));
  }
  patchSettings(patch: Partial<KanakState['settings']>): void {
    this.state.update((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
  }

  /* ---------- whole-state operations ---------- */
  replaceAll(next: KanakState): void {
    this.state.set(this.normalize(next));
  }
  loadSample(): void {
    this.state.set(sampleState());
  }
  clearAll(keepReference: boolean): void {
    const fresh = defaultState();
    if (keepReference) {
      const cur = this.state();
      fresh.categories = cur.categories;
      fresh.sources = cur.sources;
      fresh.settings = { ...cur.settings, demo: false };
    }
    this.state.set(fresh);
  }

  /* ---------- money ---------- */
  money(n: number, frac?: number): string {
    return calc.formatMoney(this.state(), n, frac === undefined ? {} : { frac });
  }
  moneySigned(n: number, frac?: number): string {
    const sign = n > 0 ? '+' : n < 0 ? '−' : '';
    return sign + this.money(Math.abs(n), frac);
  }
  get symbol(): string {
    const map: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'AED', SGD: 'S$' };
    return map[this.state().settings.currency] ?? '₹';
  }
}
