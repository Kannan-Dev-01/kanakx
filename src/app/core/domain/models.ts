/**
 * KanakX — domain models.
 *
 * Framework-free: no Angular, no HTTP, no storage. This file is the
 * TypeScript form of docs/DATA-MODEL.md and must stay in step with it.
 */

export type PersonId = string | 'me';
export type BudgetScope = 'day' | 'month' | 'year';
/** 'YYYY' | 'YYYY-MM' | 'YYYY-MM-DD' */
export type BudgetKey = string;
/** Local calendar date, 'YYYY-MM-DD' — never a timestamp. */
export type IsoDate = string;
/** Local wall-clock time, 'HH:MM' in 24h. Optional on every record. */
export type IsoTime = string;

export const PAYMENT_TYPES = [
  { id: 'upi', label: 'UPI' },
  { id: 'cash', label: 'Cash' },
  { id: 'card', label: 'Card' },
  { id: 'bank', label: 'Bank' },
  { id: 'other', label: 'Other' },
] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number]['id'];

export const CURRENCIES = {
  INR: { locale: 'en-IN', symbol: '₹' },
  USD: { locale: 'en-US', symbol: '$' },
  EUR: { locale: 'de-DE', symbol: '€' },
  GBP: { locale: 'en-GB', symbol: '£' },
  AED: { locale: 'en-AE', symbol: 'AED' },
  SGD: { locale: 'en-SG', symbol: 'S$' },
} as const;
export type CurrencyCode = keyof typeof CURRENCIES;

export interface BudgetDefaults {
  day: number;
  month: number;
  year: number;
}

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  currency: CurrencyCode;
  name: string;
  budgetDefaults: BudgetDefaults;
  demo: boolean;
  createdAt: IsoDate;
}

export interface Category {
  id: string;
  name: string;
  /** 'svg:<name>' for the illustrated set, or a literal emoji. */
  icon: string;
  /** 0–8; 1–8 are chart slots, 0 is neutral. */
  color: number;
}

export interface Friend {
  id: string;
  name: string;
  /** '#rrggbb' */
  color: string;
}

export interface Split {
  personId: PersonId;
  amount: number;
}

export interface Expense {
  id: string;
  /** The FULL bill, not your share. */
  amount: number;
  description: string;
  date: IsoDate;
  /** When it happened, 'HH:MM'. Optional — older records have none. */
  time?: IsoTime;
  categoryId: string;
  paymentType: PaymentType;
  notes: string;
  /** Who actually paid the bill. */
  paidBy: PersonId;
  /** Empty means the expense is entirely yours. */
  splits: Split[];
  createdAt?: string;
}

export interface Income {
  id: string;
  amount: number;
  description: string;
  date: IsoDate;
  time?: IsoTime;
  sourceId: string;
  notes: string;
  createdAt?: string;
}

export interface Settlement {
  id: string;
  amount: number;
  date: IsoDate;
  time?: IsoTime;
  friendId: string;
  direction: 'toMe' | 'toFriend';
  notes: string;
  createdAt?: string;
}

export interface KanakState {
  version: 1;
  settings: Settings;
  budgets: Record<BudgetKey, number>;
  categories: Category[];
  sources: Category[];
  friends: Friend[];
  expenses: Expense[];
  incomes: Income[];
  settlements: Settlement[];
}

/* ---------- ids ---------- */
export const uid = (): string =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

/* ---------- defaults ---------- */
export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'food', name: 'Food', icon: 'svg:food', color: 2 },
  { id: 'travel', name: 'Travel', icon: 'svg:taxi', color: 1 },
  { id: 'shopping', name: 'Shopping', icon: 'svg:bag', color: 5 },
  { id: 'bills', name: 'Bills', icon: 'svg:bulb', color: 4 },
  { id: 'entertainment', name: 'Entertainment', icon: 'svg:clapper', color: 7 },
  { id: 'health', name: 'Health', icon: 'svg:pill', color: 3 },
  { id: 'personal', name: 'Personal', icon: 'svg:sparkle', color: 6 },
  { id: 'friends', name: 'Friends', icon: 'svg:cheers', color: 8 },
  { id: 'other', name: 'Other', icon: 'svg:receipt', color: 0 },
];

export const DEFAULT_SOURCES: Category[] = [
  { id: 'salary', name: 'Salary', icon: 'svg:briefcase', color: 3 },
  { id: 'freelance', name: 'Freelance', icon: 'svg:laptop', color: 1 },
  { id: 'investments', name: 'Investments', icon: 'svg:growth', color: 6 },
  { id: 'gift', name: 'Gift', icon: 'svg:gift', color: 5 },
  { id: 'refund', name: 'Refund', icon: 'svg:refund', color: 4 },
  { id: 'other-income', name: 'Other', icon: 'svg:coins', color: 0 },
];

export const AVATAR_COLORS = [
  '#22c9f5', '#1975fc', '#a855f7', '#e976fc',
  '#14b8a6', '#f59e0b', '#ef4444', '#8b5cf6',
];

export const ILLUSTRATED_ICONS: [string, string][] = [
  ['food', 'Burger'], ['coffee', 'Coffee'], ['groceries', 'Groceries'], ['taxi', 'Taxi'],
  ['fuel', 'Fuel'], ['plane', 'Flight'], ['bag', 'Shopping'], ['bulb', 'Bills'],
  ['home', 'Rent'], ['phone', 'Phone'], ['clapper', 'Movies'], ['game', 'Gaming'],
  ['pill', 'Health'], ['gym', 'Fitness'], ['sparkle', 'Personal'], ['cheers', 'Friends'],
  ['gift', 'Gift'], ['book', 'Education'], ['paw', 'Pets'], ['receipt', 'Other'],
  ['briefcase', 'Salary'], ['laptop', 'Freelance'], ['growth', 'Investments'],
  ['refund', 'Refund'], ['coins', 'Cash'],
];

export const todayIso = (): IsoDate => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Current wall-clock time as 'HH:MM', for defaulting a new record. */
export const nowTime = (): IsoTime => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
};

export const defaultState = (): KanakState => ({
  version: 1,
  settings: {
    theme: 'system',
    currency: 'INR',
    name: '',
    budgetDefaults: { day: 0, month: 30000, year: 0 },
    demo: false,
    createdAt: todayIso(),
  },
  budgets: {},
  categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
  sources: DEFAULT_SOURCES.map((c) => ({ ...c })),
  friends: [],
  expenses: [],
  incomes: [],
  settlements: [],
});
