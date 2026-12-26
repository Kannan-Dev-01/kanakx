/**
 * KanakX — the calculation core.
 *
 * Pure functions over the record set: periods, expense shares, friend
 * balances, budget resolution and period summaries. No Angular, no I/O.
 * This is the part that must produce byte-identical numbers to the
 * reference web build — see docs/DATA-FORMAT.md §8.
 */
import {
  BudgetKey, BudgetScope, Category, Expense, Friend, Income, IsoDate,
  KanakState, PersonId, Settlement,
} from './models';

/* ============================================================
   Dates
   ============================================================ */
const pad = (n: number) => String(n).padStart(2, '0');
export const toIso = (d: Date): IsoDate => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseIso = (s: IsoDate): Date => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
export const today = (): IsoDate => toIso(new Date());
export const monthKey = (iso: IsoDate) => iso.slice(0, 7);
export const yearKey = (iso: IsoDate) => iso.slice(0, 4);
export const daysInMonth = (y: number, m: number) => new Date(y, m, 0).getDate();
export const addDays = (iso: IsoDate, n: number) => { const d = parseIso(iso); d.setDate(d.getDate() + n); return toIso(d); };
export const addMonths = (iso: IsoDate, n: number) => { const d = parseIso(iso); d.setDate(1); d.setMonth(d.getMonth() + n); return toIso(d); };

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
export const sum = <T>(arr: T[], f?: (x: T) => number): number =>
  arr.reduce((a, x) => a + (f ? f(x) : (x as unknown as number)), 0);

/* ============================================================
   Periods
   ============================================================ */
export type PeriodMode = BudgetScope | 'all' | 'custom';

export interface PeriodRange {
  mode: PeriodMode;
  start: IsoDate;
  end: IsoDate;
  label: string;
  short: string;
}

export const fmtMonth = (mk: string) => {
  const [y, m] = mk.split('-').map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
};

export const periodRange = (mode: BudgetScope, date: IsoDate): PeriodRange => {
  const d = parseIso(date);
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  if (mode === 'day') {
    return { mode, start: date, end: date, label: fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }), short: dayLabel(date) };
  }
  if (mode === 'year') {
    return { mode, start: `${y}-01-01`, end: `${y}-12-31`, label: String(y), short: String(y) };
  }
  const mk = `${y}-${pad(m)}`;
  return { mode, start: `${mk}-01`, end: `${mk}-${pad(daysInMonth(y, m))}`, label: fmtMonth(mk), short: `${MONTHS[m - 1]} ${y}` };
};

export const allTimeRange = (): PeriodRange => ({ mode: 'all', start: '0000-01-01', end: '9999-12-31', label: 'All time', short: 'All time' });

export const inRange = (iso: IsoDate, r: { start: IsoDate; end: IsoDate }) => iso >= r.start && iso <= r.end;

export const shiftPeriod = (mode: BudgetScope, date: IsoDate, n: number): IsoDate => {
  if (mode === 'day') return addDays(date, n);
  if (mode === 'month') return addMonths(date, n);
  const d = parseIso(date);
  d.setFullYear(d.getFullYear() + n);
  return toIso(d);
};

export const fmtDate = (iso: IsoDate, opts?: Intl.DateTimeFormatOptions) =>
  iso ? parseIso(iso).toLocaleDateString('en-IN', opts ?? { day: 'numeric', month: 'short', year: 'numeric' }) : '';

/** 'HH:MM' -> the viewer's locale ('2:30 pm'). Empty for a missing time. */
export const fmtTime = (t?: string): string => {
  if (!validTime(t)) return '';
  const [h, m] = t!.split(':').map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
};

export const validTime = (t?: string): boolean => {
  if (typeof t !== 'string' || !/^\d{1,2}:\d{2}$/.test(t)) return false;
  const [h, m] = t.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
};

/** Normalises '9:05' to '09:05'; returns '' for anything unusable. */
export const normalizeTime = (t?: string): string => {
  if (!validTime(t)) return '';
  const [h, m] = t!.split(':').map(Number);
  return `${pad(h)}:${pad(m)}`;
};

export const dayLabel = (iso: IsoDate) => {
  const t = today();
  if (iso === t) return 'Today';
  if (iso === addDays(t, -1)) return 'Yesterday';
  return fmtDate(iso, { weekday: 'short', day: 'numeric', month: 'short' });
};

/* ============================================================
   Expense shares
   ============================================================ */
export interface Shares {
  /** The part that counts as YOUR spending. */
  myShare: number;
  /** Money you fronted for others — owed to you, never your spending. */
  paidForFriends: number;
  friendsOwe: Record<string, number>;
  iOwe: Record<string, number>;
  involvesFriends: boolean;
}

export const shares = (e: Expense): Shares => {
  const splits = Array.isArray(e.splits) ? e.splits : [];
  const amount = Number(e.amount) || 0;
  const out: Shares = {
    myShare: 0, paidForFriends: 0, friendsOwe: {}, iOwe: {},
    involvesFriends: splits.some((s) => s.personId !== 'me') || (!!e.paidBy && e.paidBy !== 'me'),
  };
  const mine = splits.find((s) => s.personId === 'me');
  if (!e.paidBy || e.paidBy === 'me') {
    if (!splits.length) { out.myShare = amount; return out; }
    out.myShare = mine ? Number(mine.amount) || 0 : 0;
    for (const s of splits) {
      if (s.personId === 'me') continue;
      const a = Number(s.amount) || 0;
      out.friendsOwe[s.personId] = (out.friendsOwe[s.personId] || 0) + a;
      out.paidForFriends += a;
    }
    return out;
  }
  out.myShare = splits.length ? (mine ? Number(mine.amount) || 0 : 0) : amount;
  if (out.myShare > 0) out.iOwe[e.paidBy] = out.myShare;
  return out;
};

/** Split `total` between `ids`, distributing the remainder a paisa at a time. */
export const equalSplit = (total: number, ids: PersonId[]): { personId: PersonId; amount: number }[] => {
  const n = ids.length;
  if (!n) return [];
  const base = Math.floor((total * 100) / n) / 100;
  let rem = round2(total - base * n);
  return ids.map((id) => {
    let a = base;
    if (rem > 0.004) { a = round2(a + 0.01); rem = round2(rem - 0.01); }
    return { personId: id, amount: a };
  });
};

/* ============================================================
   Budgets — custom → default → derived
   ============================================================ */
export type BudgetSource = 'custom' | 'default' | 'derived' | 'none';
export interface BudgetInfo { amount: number; source: BudgetSource; note?: string; }

export const budgetKeyFor = (scope: BudgetScope, iso: IsoDate): BudgetKey =>
  scope === 'day' ? iso : scope === 'year' ? iso.slice(0, 4) : iso.slice(0, 7);

export const budgetInfo = (state: KanakState, scope: BudgetScope, key: BudgetKey): BudgetInfo => {
  const custom = (k: BudgetKey): number | null => {
    const v = state.budgets[k];
    return v === undefined || v === null || (v as unknown) === '' ? null : Number(v) || 0;
  };
  const d = state.settings.budgetDefaults;

  const monthBudget = (mk: string): BudgetInfo => {
    const c = custom(mk);
    if (c !== null) return { amount: c, source: 'custom' };
    if (d.month > 0) return { amount: d.month, source: 'default' };
    const yc = custom(mk.slice(0, 4));
    if (yc !== null) return { amount: round2(yc / 12), source: 'derived', note: 'yearly budget ÷ 12' };
    if (d.year > 0) return { amount: round2(d.year / 12), source: 'derived', note: 'yearly budget ÷ 12' };
    if (d.day > 0) {
      const [y, m] = mk.split('-').map(Number);
      return { amount: round2(d.day * daysInMonth(y, m)), source: 'derived', note: 'daily budget × days' };
    }
    return { amount: 0, source: 'none' };
  };

  if (scope === 'month') return monthBudget(key);

  if (scope === 'year') {
    const c = custom(key);
    if (c !== null) return { amount: c, source: 'custom' };
    if (d.year > 0) return { amount: d.year, source: 'default' };
    let total = 0;
    for (let m = 1; m <= 12; m++) {
      const mk = `${key}-${pad(m)}`;
      const cm = custom(mk);
      if (cm !== null) total += cm;
      else if (d.month > 0) total += d.month;
      else if (d.day > 0) total += d.day * daysInMonth(Number(key), m);
    }
    total = round2(total);
    return total > 0 ? { amount: total, source: 'derived', note: 'sum of monthly budgets' } : { amount: 0, source: 'none' };
  }

  const c = custom(key);
  if (c !== null) return { amount: c, source: 'custom' };
  if (d.day > 0) return { amount: d.day, source: 'default' };
  const mk = monthKey(key);
  const mb = monthBudget(mk);
  if (mb.amount > 0) {
    const [y, m] = mk.split('-').map(Number);
    const dim = daysInMonth(y, m);
    return { amount: round2(mb.amount / dim), source: 'derived', note: `monthly budget ÷ ${dim} days` };
  }
  return { amount: 0, source: 'none' };
};

export const budgetSourceText = (info: BudgetInfo, scope: BudgetScope): string =>
  info.source === 'custom' ? `Set for this ${scope}`
    : info.source === 'default' ? `Your default ${scope === 'day' ? 'daily' : scope === 'year' ? 'yearly' : 'monthly'} budget`
    : info.source === 'derived' ? `From ${info.note}`
    : 'No budget set yet';

/* ============================================================
   Period summary
   ============================================================ */
export interface FriendTotals {
  id: string; owesMe: number; iOwe: number; received: number; paid: number; count: number; net: number;
}

export interface CategoryTotal { id: string; amount: number; pct: number; cat: Category; }

export interface Summary {
  range: PeriodRange;
  expenses: Expense[];
  incomes: Income[];
  settlements: Settlement[];
  income: number;
  spent: number;
  paidForFriends: number;
  friendsOwe: number;
  iOwe: number;
  outOfPocket: number;
  net: number;
  budget: number;
  budgetInfo: BudgetInfo;
  remaining: number;
  savings: number;
  byCategory: Record<string, number>;
  byPayment: Record<string, number>;
  friends: Record<string, FriendTotals>;
  categoryList: CategoryTotal[];
  monthSpent?: number;
  monthBudget?: number;
  monthLabel?: string;
}

const findCat = (state: KanakState, id: string): Category =>
  state.categories.find((c) => c.id === id) ?? { id, name: 'Uncategorised', icon: 'svg:receipt', color: 0 };

export const summarize = (state: KanakState, r: PeriodRange): Summary => {
  const expenses = state.expenses.filter((e) => inRange(e.date, r));
  const incomes = state.incomes.filter((e) => inRange(e.date, r));
  const settlements = state.settlements.filter((e) => inRange(e.date, r));

  const out: Summary = {
    range: r, expenses, incomes, settlements,
    income: 0, spent: 0, paidForFriends: 0, friendsOwe: 0, iOwe: 0, outOfPocket: 0,
    net: 0, budget: 0, budgetInfo: { amount: 0, source: 'none' }, remaining: 0, savings: 0,
    byCategory: {}, byPayment: {}, friends: {}, categoryList: [],
  };

  const fr = (id: string): FriendTotals =>
    (out.friends[id] ??= { id, owesMe: 0, iOwe: 0, received: 0, paid: 0, count: 0, net: 0 });

  for (const e of expenses) {
    const sh = shares(e);
    out.spent += sh.myShare;
    out.paidForFriends += sh.paidForFriends;
    if (!e.paidBy || e.paidBy === 'me') out.outOfPocket += Number(e.amount) || 0;
    out.byCategory[e.categoryId] = (out.byCategory[e.categoryId] || 0) + sh.myShare;
    out.byPayment[e.paymentType || 'other'] = (out.byPayment[e.paymentType || 'other'] || 0) + sh.myShare;
    for (const [id, a] of Object.entries(sh.friendsOwe)) { const f = fr(id); f.owesMe += a; f.count++; out.friendsOwe += a; }
    for (const [id, a] of Object.entries(sh.iOwe)) { const f = fr(id); f.iOwe += a; f.count++; out.iOwe += a; }
  }
  for (const i of incomes) out.income += Number(i.amount) || 0;
  for (const st of settlements) {
    const f = fr(st.friendId); f.count++;
    if (st.direction === 'toMe') f.received += Number(st.amount) || 0;
    else f.paid += Number(st.amount) || 0;
  }
  for (const f of state.friends) fr(f.id);
  for (const f of Object.values(out.friends)) f.net = round2(f.owesMe - f.iOwe - f.received + f.paid);

  out.income = round2(out.income);
  out.spent = round2(out.spent);
  out.paidForFriends = round2(out.paidForFriends);
  out.friendsOwe = round2(out.friendsOwe);
  out.iOwe = round2(out.iOwe);
  out.outOfPocket = round2(out.outOfPocket);
  out.net = round2(out.friendsOwe - out.iOwe);

  out.budgetInfo = r.mode === 'all' || r.mode === 'custom'
    ? { amount: 0, source: 'none' }
    : budgetInfo(state, r.mode as BudgetScope, budgetKeyFor(r.mode as BudgetScope, r.start));
  out.budget = out.budgetInfo.amount;
  out.remaining = round2(out.budget - out.spent);
  out.savings = round2(out.income - out.spent);

  if (r.mode === 'day') {
    const mk = monthKey(r.start);
    const [y, m] = mk.split('-').map(Number);
    const mr = { start: `${mk}-01`, end: `${mk}-${pad(daysInMonth(y, m))}` };
    out.monthSpent = round2(sum(state.expenses.filter((e) => inRange(e.date, mr)), (e) => shares(e).myShare));
    out.monthBudget = budgetInfo(state, 'month', mk).amount;
    out.monthLabel = `${MONTHS[m - 1]} ${y}`;
  }

  out.categoryList = Object.entries(out.byCategory)
    .map(([id, amount]) => ({ id, amount: round2(amount), cat: findCat(state, id), pct: 0 }))
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  for (const c of out.categoryList) c.pct = out.spent ? (c.amount / out.spent) * 100 : 0;

  return out;
};

/** All-time balance with one friend, after settlements. */
export const friendBalanceAllTime = (state: KanakState, friendId: string): FriendTotals => {
  const s = summarize(state, allTimeRange());
  return s.friends[friendId] ?? { id: friendId, owesMe: 0, iOwe: 0, received: 0, paid: 0, count: 0, net: 0 };
};

/* ============================================================
   Series + feed
   ============================================================ */
export interface SeriesPoint { key: string; label: string; expense: number; income: number; color?: number; }
export interface Series { kind: 'daily' | 'monthly' | 'category'; points: SeriesPoint[]; tickEvery: number; }

export const series = (s: Summary): Series => {
  const r = s.range;
  if (r.mode === 'month') {
    const [y, m] = r.start.split('-').map(Number);
    const n = daysInMonth(y, m);
    const pts: SeriesPoint[] = Array.from({ length: n }, (_, i) => ({
      key: `${r.start.slice(0, 8)}${pad(i + 1)}`, label: String(i + 1), expense: 0, income: 0,
    }));
    for (const e of s.expenses) { const p = pts[parseIso(e.date).getDate() - 1]; if (p) p.expense += shares(e).myShare; }
    for (const e of s.incomes) { const p = pts[parseIso(e.date).getDate() - 1]; if (p) p.income += Number(e.amount) || 0; }
    return { kind: 'daily', points: pts, tickEvery: 5 };
  }
  if (r.mode === 'year') {
    const y = r.start.slice(0, 4);
    const pts: SeriesPoint[] = MONTHS.map((mm, i) => ({ key: `${y}-${pad(i + 1)}`, label: mm, expense: 0, income: 0 }));
    for (const e of s.expenses) pts[parseIso(e.date).getMonth()].expense += shares(e).myShare;
    for (const e of s.incomes) pts[parseIso(e.date).getMonth()].income += Number(e.amount) || 0;
    return { kind: 'monthly', points: pts, tickEvery: 1 };
  }
  return {
    kind: 'category',
    points: s.categoryList.map((c) => ({ key: c.id, label: c.cat.name, expense: c.amount, income: 0, color: c.cat.color })),
    tickEvery: 1,
  };
};

export type FeedKind = 'expense' | 'income' | 'settlement';
export interface FeedRow { kind: FeedKind; date: IsoDate; rec: Expense | Income | Settlement; sort: string; }

/** Sort key: day, then wall-clock time, then the order it was entered.
 *  A record with no time sorts as midnight, so it sits last in a day
 *  listed newest-first. */
const sortKey = (r: { date: string; time?: string; createdAt?: string }): string =>
  `${r.date}T${normalizeTime(r.time) || '00:00'}|${r.createdAt ?? ''}`;

export const feed = (s: Summary): FeedRow[] => {
  const rows: FeedRow[] = [
    ...s.expenses.map((r) => ({ kind: 'expense' as const, date: r.date, rec: r, sort: sortKey(r) })),
    ...s.incomes.map((r) => ({ kind: 'income' as const, date: r.date, rec: r, sort: sortKey(r) })),
    ...s.settlements.map((r) => ({ kind: 'settlement' as const, date: r.date, rec: r, sort: sortKey(r) })),
  ];
  rows.sort((a, b) => (a.sort < b.sort ? 1 : a.sort > b.sort ? -1 : 0));
  return rows;
};

/* ============================================================
   Money formatting
   ============================================================ */
export const formatMoney = (state: KanakState, n: number, opts: { frac?: number } = {}): string => {
  const code = state.settings.currency || 'INR';
  const v = Number(n) || 0;
  const frac = opts.frac ?? (Number.isInteger(v) ? 0 : 2);
  try {
    return new Intl.NumberFormat(
      ({ INR: 'en-IN', USD: 'en-US', EUR: 'de-DE', GBP: 'en-GB', AED: 'en-AE', SGD: 'en-SG' } as Record<string, string>)[code] ?? 'en-IN',
      { style: 'currency', currency: code, minimumFractionDigits: frac, maximumFractionDigits: frac },
    ).format(v);
  } catch {
    return '₹' + v.toFixed(frac);
  }
};

export const personName = (state: KanakState, id: PersonId): string =>
  id === 'me' ? 'You' : (state.friends.find((f: Friend) => f.id === id)?.name ?? 'Unknown');
