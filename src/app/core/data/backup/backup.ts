/**
 * KanakX — backup engine.
 *
 * The portable contract between every version of this app: build and read
 * the versioned envelope, encrypt/decrypt it, validate and repair what
 * comes in, and plan a merge before anything is written.
 *
 * Spec: ../../../../../kosh/docs/DATA-FORMAT.md — files written here open in
 * the reference web build and vice versa. Pure TypeScript: no Angular, no I/O.
 */
import {
  AVATAR_COLORS, Category, CURRENCIES, CurrencyCode, Expense, Friend, Income,
  KanakState, PAYMENT_TYPES, PaymentType, PersonId, Settlement, defaultState, uid,
} from '../../domain/models';
import { daysInMonth, normalizeTime, round2, sum, toIso, parseIso } from '../../domain/calc';

export const SCHEMA = 2;
export const APP_VERSION = '1.0';
/** Files from the reference build carry app: 'kosh'; both are accepted. */
const KNOWN_APPS = ['kanakx', 'kosh'];

const RECORD_KINDS = [
  ['expenses', 'expense'],
  ['incomes', 'income'],
  ['settlements', 'settlement'],
] as const;
const LISTS = ['categories', 'sources', 'friends', 'expenses', 'incomes', 'settlements'] as const;

/* ============================================================
   Types
   ============================================================ */
export interface BackupData {
  settings: KanakState['settings'];
  budgets: Record<string, number>;
  categories: Category[];
  sources: Category[];
  friends: Friend[];
  expenses: Expense[];
  incomes: Income[];
  settlements: Settlement[];
}

export interface Envelope {
  app: string;
  kind: 'backup';
  schema: number;
  appVersion?: string;
  exportedAt: string;
  source?: string;
  counts?: Record<string, number>;
  checksum?: string;
  encrypted?: boolean;
  data: Partial<BackupData>;
}

export interface EncryptedEnvelope {
  app: string;
  kind: 'backup';
  encrypted: true;
  schema: number;
  appVersion?: string;
  exportedAt: string;
  cipher: string;
  kdf: { name: string; hash: string; iterations: number; salt: string };
  iv: string;
  payload: string;
}

export interface Issue {
  level: 'error' | 'warn';
  message: string;
  where: string;
}

export interface ValidationReport {
  state: KanakState;
  issues: Issue[];
  counts: Record<string, number>;
  repaired: number;
  integrity: 'ok' | 'mismatch' | 'none';
  total: number;
  errors: number;
  warnings: number;
}

export interface MergeOptions {
  keepDuplicates?: boolean;
  overwriteBudgets?: boolean;
  importSettings?: boolean;
}

export interface MergePlan {
  mode: 'merge' | 'replace';
  added: number;
  updated: number;
  duplicates: number;
  removed: number;
  newFriends: number;
  newCategories: number;
  result: KanakState;
}

export type ParseResult =
  | { encrypted: true; envelope: EncryptedEnvelope }
  | { encrypted?: false; envelope: Envelope; csv?: boolean };

export type BackupErrorCode =
  | 'empty' | 'bad-json' | 'not-kanakx' | 'no-header'
  | 'no-crypto' | 'bad-password' | 'read';

export class BackupError extends Error {
  constructor(readonly code: BackupErrorCode) {
    super(code);
  }
}

/* ============================================================
   Helpers
   ============================================================ */
const CTRL = new RegExp('[\\u0000-\\u001f\\u007f]', 'g');
const clean = (v: unknown, max = 500): string =>
  String(v ?? '').replace(CTRL, '').replace(/[ \t]+/g, ' ').trim().slice(0, max);

const pad2 = (n: number) => String(n).padStart(2, '0');
/** Not a type guard on purpose: narrowing a string to `never` in the else
 *  branch would break the fallback paths below. */
const validDate = (s: unknown): boolean =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toIso(parseIso(s)) === s;

const num = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** FNV-1a 32-bit — detects corruption and hand-editing, not tampering. */
export const checksum = (str: string): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
};

/** Key order is part of the contract — do not reorder. */
const canonical = (d: Partial<BackupData>): string =>
  JSON.stringify({
    settings: d.settings,
    budgets: d.budgets,
    categories: d.categories,
    sources: d.sources,
    friends: d.friends,
    expenses: d.expenses,
    incomes: d.incomes,
    settlements: d.settlements,
  });

const b64 = {
  enc(buf: ArrayBuffer | Uint8Array): string {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, Array.from(b.subarray(i, i + 0x8000)));
    }
    return btoa(s);
  },
  dec(s: string): Uint8Array {
    const bin = atob(String(s).trim());
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};

export const cryptoAvailable = (): boolean =>
  !!(globalThis.crypto && globalThis.crypto.subtle && globalThis.crypto.getRandomValues);

/* ============================================================
   Build
   ============================================================ */
export function build(state: KanakState): Envelope {
  const data: BackupData = {
    settings: state.settings,
    budgets: state.budgets,
    categories: state.categories,
    sources: state.sources,
    friends: state.friends,
    expenses: state.expenses,
    incomes: state.incomes,
    settlements: state.settlements,
  };
  const counts: Record<string, number> = { budgets: Object.keys(data.budgets ?? {}).length };
  for (const k of LISTS) counts[k] = (data[k] ?? []).length;
  return {
    app: 'kanakx',
    kind: 'backup',
    schema: SCHEMA,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    counts,
    checksum: checksum(canonical(data)),
    data,
  };
}

/* ============================================================
   Encryption — AES-GCM 256 with a PBKDF2-SHA256 derived key
   ============================================================ */
export const KDF_ITERATIONS = 250000;

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encrypt(envelope: Envelope, password: string): Promise<EncryptedEnvelope> {
  if (!cryptoAvailable()) throw new BackupError('no-crypto');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, KDF_ITERATIONS);
  const plain = new TextEncoder().encode(JSON.stringify(envelope));
  const buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, plain);
  return {
    app: 'kanakx',
    kind: 'backup',
    encrypted: true,
    schema: SCHEMA,
    appVersion: APP_VERSION,
    exportedAt: envelope.exportedAt,
    cipher: 'AES-GCM-256',
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: KDF_ITERATIONS, salt: b64.enc(salt) },
    iv: b64.enc(iv),
    payload: b64.enc(buf),
  };
}

export async function decrypt(env: EncryptedEnvelope, password: string): Promise<Envelope> {
  if (!cryptoAvailable()) throw new BackupError('no-crypto');
  const kdf = env.kdf ?? ({} as EncryptedEnvelope['kdf']);
  // Clamp so an untrusted file cannot demand unbounded work.
  const iterations = Math.min(2000000, Math.max(1000, Number(kdf.iterations) || KDF_ITERATIONS));
  const key = await deriveKey(password, b64.dec(kdf.salt), iterations);
  let buf: ArrayBuffer;
  try {
    buf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64.dec(env.iv) as BufferSource }, key, b64.dec(env.payload) as BufferSource,
    );
  } catch {
    // A wrong password and a corrupted file are indistinguishable by design.
    throw new BackupError('bad-password');
  }
  try {
    return JSON.parse(new TextDecoder().decode(buf)) as Envelope;
  } catch {
    throw new BackupError('bad-json');
  }
}

/* ============================================================
   Parse — detect the shape from content, never the extension
   ============================================================ */
export const isEncrypted = (o: unknown): o is EncryptedEnvelope => {
  const e = o as EncryptedEnvelope;
  return !!(e && e.encrypted === true && e.payload && e.kdf);
};

export function parseText(text: string, name = ''): ParseResult {
  const t = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!t) throw new BackupError('empty');

  if (t[0] === '{' || t[0] === '[') {
    let o: unknown;
    try {
      o = JSON.parse(t);
    } catch {
      throw new BackupError('bad-json');
    }
    if (Array.isArray(o)) throw new BackupError('not-kanakx');
    if (isEncrypted(o)) return { encrypted: true, envelope: o };

    const env = o as Envelope & Partial<BackupData>;
    if (env.data && (KNOWN_APPS.includes(env.app) || Array.isArray(env.data.expenses))) {
      return { envelope: env };
    }
    // v1: a flat state object from an older build
    if (Array.isArray(env.expenses) || Array.isArray(env.incomes) || Array.isArray(env.friends)) {
      return {
        envelope: {
          app: 'kanakx', kind: 'backup', schema: 1,
          exportedAt: env.exportedAt ?? '',
          data: o as Partial<BackupData>,
        },
      };
    }
    throw new BackupError('not-kanakx');
  }

  if (/\.csv$/i.test(name) || t.indexOf(',') >= 0) return { envelope: fromCSV(t), csv: true };
  throw new BackupError('not-kanakx');
}

/* ============================================================
   Tolerant date reader (CSV and files from other tools)
   ============================================================ */
const MONTHS3 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const mkISO = (y: number, m: number, d: number): string | null => {
  if (y < 100) y += 2000;
  if (!(y >= 1900 && y <= 2999 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const iso = `${y}-${pad2(m)}-${pad2(d)}`;
  return validDate(iso) ? iso : null;
};

const fromSerial = (n: number): string | null => {
  if (!(n > 20000 && n < 60000)) return null;
  const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
  return isNaN(d.getTime()) ? null : mkISO(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
};

/** ISO, Excel serials, day-first and month-first numerics, written months. */
export function parseDate(v: unknown): string | null {
  if (typeof v === 'number') return fromSerial(v);
  const s = clean(v, 40).replace(/(\d)(st|nd|rd|th)/gi, '$1');
  if (!s) return null;
  if (validDate(s)) return s;
  if (/^\d+(\.\d+)?$/.test(s)) return fromSerial(Number(s));

  let m = s.match(/^(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})$/);
  if (m) return mkISO(+m[1], +m[2], +m[3]);

  m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/);
  if (m) {
    const a = +m[1], b = +m[2], y = +m[3];
    if (a > 12 && b <= 12) return mkISO(y, b, a);
    if (b > 12 && a <= 12) return mkISO(y, a, b);
    return mkISO(y, b, a); // ambiguous values are read day-first
  }

  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,})\.?,?\s+(\d{2,4})$/);
  if (m) {
    const mi = MONTHS3.indexOf(m[2].slice(0, 3).toLowerCase());
    if (mi >= 0) return mkISO(+m[3], mi + 1, +m[1]);
  }
  m = s.match(/^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{2,4})$/);
  if (m) {
    const mi = MONTHS3.indexOf(m[1].slice(0, 3).toLowerCase());
    if (mi >= 0) return mkISO(+m[3], mi + 1, +m[2]);
  }

  const d = new Date(s);
  if (isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  return y >= 1900 && y <= 2999 ? toIso(d) : null;
}

/* ============================================================
   CSV import — reads KanakX's own CSV export
   ============================================================ */
function splitCSV(line: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const money = (v: unknown): number | null => {
  const n = Number(String(v ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? Math.abs(n) : null;
};

export function fromCSV(text: string): Envelope {
  const lines = text.split(/\r?\n/);
  const hi = lines.findIndex((l) => /(^|,)\s*"?date"?\s*(,|$)/i.test(l));
  if (hi < 0) throw new BackupError('no-header');

  const head = splitCSV(lines[hi]).map((h) => h.toLowerCase().replace(/^"|"$/g, ''));
  const col = (...names: string[]): number => {
    for (const n of names) {
      const i = head.findIndex((h) => h === n || h.indexOf(n) === 0);
      if (i >= 0) return i;
    }
    return -1;
  };
  const ci = {
    date: col('date'), time: col('time'), type: col('type'), desc: col('description'),
    cat: col('category / source', 'category'), amount: col('total amount', 'amount'),
    paidBy: col('paid by'), split: col('split'), pay: col('payment'), notes: col('notes'),
  };

  const cats = new Map<string, Category>();
  const srcs = new Map<string, Category>();
  const friends = new Map<string, Friend>();

  const catId = (name: unknown): string => {
    const n = clean(name, 40) || 'Other';
    const k = n.toLowerCase();
    if (!cats.has(k)) cats.set(k, { id: uid(), name: n, icon: 'svg:receipt', color: (cats.size % 8) + 1 });
    return cats.get(k)!.id;
  };
  const srcId = (name: unknown): string => {
    const n = clean(name, 40) || 'Other';
    const k = n.toLowerCase();
    if (!srcs.has(k)) srcs.set(k, { id: uid(), name: n, icon: 'svg:coins', color: (srcs.size % 8) + 1 });
    return srcs.get(k)!.id;
  };
  const friendId = (name: unknown): PersonId => {
    const n = clean(name, 40);
    if (!n || /^(you|me|self)$/i.test(n)) return 'me';
    const k = n.toLowerCase();
    if (!friends.has(k)) {
      friends.set(k, { id: uid(), name: n, color: AVATAR_COLORS[friends.size % AVATAR_COLORS.length] });
    }
    return friends.get(k)!.id;
  };

  const expenses: Expense[] = [];
  const incomes: Income[] = [];
  const settlements: Settlement[] = [];

  for (let i = hi + 1; i < lines.length; i++) {
    if (!lines[i] || !lines[i].trim()) continue;
    const c = splitCSV(lines[i]);
    const date = parseDate(c[ci.date]);
    if (!date) continue;
    const type = clean(c[ci.type] || 'Expense', 20).toLowerCase();
    const amount = money(c[ci.amount]);
    if (amount == null || amount <= 0) continue;
    const description = clean(c[ci.desc], 200);
    const time = ci.time >= 0 ? normalizeTime(clean(c[ci.time], 8)) : '';
    const notes = ci.notes >= 0 ? clean(c[ci.notes], 500) : '';

    if (type.indexOf('income') === 0) {
      incomes.push({ id: uid(), amount, description, date, ...(time ? { time } : {}), sourceId: srcId(c[ci.cat]), notes });
      continue;
    }
    if (type.indexOf('settle') === 0) {
      const payer = clean(c[ci.paidBy], 40);
      const toMe = !!payer && !/^(you|me|self)$/i.test(payer);
      const other = toMe ? payer : (description.match(/you paid (.+)/i)?.[1] ?? '');
      const fid = friendId(other || payer);
      if (fid !== 'me') {
        settlements.push({ id: uid(), amount, date, ...(time ? { time } : {}), friendId: String(fid), direction: toMe ? 'toMe' : 'toFriend', notes });
      }
      continue;
    }

    const splits: { personId: PersonId; amount: number }[] = [];
    const raw = ci.split >= 0 ? clean(c[ci.split], 400) : '';
    if (raw) {
      for (const part of raw.split(';')) {
        const m = part.trim().match(/^(.*?)[\s:]+([^\s]*[\d.,]+)$/);
        if (m) {
          const a = money(m[2]);
          if (a != null) splits.push({ personId: friendId(m[1]), amount: round2(a) });
        }
      }
    }
    const payLabel = ci.pay >= 0 ? clean(c[ci.pay], 20) : '';
    const paymentType = (PAYMENT_TYPES.find((p) => p.label.toLowerCase() === payLabel.toLowerCase())?.id ?? 'other') as PaymentType;
    expenses.push({
      id: uid(), amount, description, date, ...(time ? { time } : {}),
      categoryId: catId(c[ci.cat]), paymentType, notes,
      paidBy: ci.paidBy >= 0 ? friendId(c[ci.paidBy]) : 'me',
      splits,
    });
  }

  return {
    app: 'kanakx', kind: 'backup', schema: SCHEMA, source: 'csv', exportedAt: '',
    data: {
      categories: [...cats.values()], sources: [...srcs.values()], friends: [...friends.values()],
      expenses, incomes, settlements,
    },
  };
}

/* ============================================================
   Validate & repair — one bad row never costs the file
   ============================================================ */
export function validate(envelope: Envelope): ValidationReport {
  const raw = (envelope?.data ?? {}) as Partial<BackupData> & Record<string, unknown>;
  const issues: Issue[] = [];
  const add = (level: 'error' | 'warn', message: string, where = ''): void => {
    if (issues.length < 400) issues.push({ level, message, where });
  };
  const state = defaultState();
  let repaired = 0;

  /* settings */
  if (raw.settings && typeof raw.settings === 'object') {
    const st = raw.settings as KanakState['settings'] & { defaultBudget?: number };
    if (st.currency && CURRENCIES[st.currency as CurrencyCode]) state.settings.currency = st.currency as CurrencyCode;
    else if (st.currency) add('warn', `Unknown currency in the file — kept ${state.settings.currency}`, 'settings');
    state.settings.name = clean(st.name, 60);
    const bd = st.budgetDefaults ?? ({} as KanakState['settings']['budgetDefaults']);
    const monthDefault = num(bd.month) !== null ? num(bd.month) : num(st.defaultBudget);
    state.settings.budgetDefaults = {
      day: Math.max(0, num(bd.day) ?? 0),
      month: Math.max(0, monthDefault ?? 0),
      year: Math.max(0, num(bd.year) ?? 0),
    };
    state.settings.demo = false;
    if (validDate(st.createdAt)) state.settings.createdAt = String(st.createdAt);
  }

  /* budgets */
  state.budgets = {};
  for (const [k, v] of Object.entries(raw.budgets ?? {})) {
    const okKey = /^\d{4}$/.test(k) || /^\d{4}-\d{2}$/.test(k) || validDate(k);
    const n = num(v);
    if (!okKey) add('warn', `Budget key "${clean(k, 20)}" is not a day, month or year — skipped`, 'budgets');
    else if (n === null || n < 0) add('warn', `Budget for ${clean(k, 20)} is not a valid amount — skipped`, 'budgets');
    else state.budgets[k] = round2(n);
  }

  /* categories & sources */
  for (const [key, label, defIcon] of [
    ['categories', 'category', 'svg:receipt'],
    ['sources', 'source', 'svg:coins'],
  ] as const) {
    const list = raw[key];
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    const out: Category[] = [];
    list.forEach((c: unknown, i: number) => {
      const where = `${key}[${i}]`;
      if (!c || typeof c !== 'object') { add('warn', `Skipped an invalid ${label}`, where); return; }
      const cat = c as Category;
      const name = clean(cat.name, 40);
      if (!name) { add('warn', `Skipped a ${label} with no name`, where); return; }
      let id = clean(cat.id, 40) || uid();
      if (seen.has(id)) { id = uid(); repaired++; }
      seen.add(id);
      const color = Number.isInteger(cat.color) && cat.color >= 0 && cat.color <= 8 ? cat.color : 0;
      out.push({ id, name, icon: clean(cat.icon, 30) || defIcon, color });
    });
    if (out.length) state[key] = out;
  }

  /* friends */
  if (Array.isArray(raw.friends)) {
    const seen = new Set<string>();
    state.friends = raw.friends
      .map((f: unknown, i: number): Friend | null => {
        const where = `friends[${i}]`;
        if (!f || typeof f !== 'object') { add('warn', 'Skipped an invalid friend', where); return null; }
        const fr = f as Friend;
        const name = clean(fr.name, 40);
        if (!name) { add('warn', 'Skipped a friend with no name', where); return null; }
        let id = clean(fr.id, 40) || uid();
        if (seen.has(id)) { id = uid(); repaired++; }
        seen.add(id);
        const color = /^#[0-9a-f]{3,8}$/i.test(String(fr.color)) ? fr.color : AVATAR_COLORS[seen.size % AVATAR_COLORS.length];
        return { id, name, color };
      })
      .filter((f): f is Friend => f !== null);
  }

  const catIds = new Set(state.categories.map((c) => c.id));
  const srcIds = new Set(state.sources.map((c) => c.id));
  const friendIds = new Set(state.friends.map((f) => f.id));
  const fallbackCat = () => (state.categories.find((c) => c.id === 'other') ?? state.categories[0])?.id ?? 'other';
  const fallbackSrc = () => (state.sources.find((c) => c.id === 'other-income') ?? state.sources[0])?.id ?? 'other-income';

  let addedGhost = false;
  const ensureFriend = (id: string, where: string): string => {
    if (id === 'me' || friendIds.has(id)) return id;
    const nf: Friend = {
      id: clean(id, 40) || uid(),
      name: 'Unknown friend',
      color: AVATAR_COLORS[state.friends.length % AVATAR_COLORS.length],
    };
    state.friends.push(nf);
    friendIds.add(nf.id);
    repaired++;
    if (!addedGhost) {
      add('warn', 'Some records referred to a friend that was not in the file — added as "Unknown friend"', where);
      addedGhost = true;
    }
    return nf.id;
  };

  /* records */
  for (const [key, label] of RECORD_KINDS) {
    const list = raw[key];
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    const out: (Expense | Income | Settlement)[] = [];

    list.forEach((r: unknown, i: number) => {
      const where = `${key}[${i}]`;
      if (!r || typeof r !== 'object') { add('error', `Skipped an invalid ${label}`, where); return; }
      const rec = r as Expense & Income & Settlement;

      const amount = num(rec.amount);
      if (amount === null || amount === 0) { add('error', `Skipped ${label} with an invalid amount`, where); return; }
      if (amount < 0) { add('warn', `A ${label} had a negative amount — imported as positive`, where); repaired++; }

      let date: string = rec.date;
      if (!validDate(date)) {
        const p = parseDate(date);
        if (!p) { add('error', `Skipped ${label} with an unreadable date`, where); return; }
        add('warn', `Date "${clean(rec.date, 20)}" read as ${p}`, where);
        date = p;
        repaired++;
      }

      let id = clean(rec.id, 40) || uid();
      if (seen.has(id)) { id = uid(); repaired++; }
      seen.add(id);

      // an unreadable time is dropped rather than skipping the record
      const time = normalizeTime(clean(rec.time, 8));
      if (rec.time && !time) add('warn', 'A time could not be read and was left blank', where);
      const base = {
        id,
        amount: round2(Math.abs(amount)),
        date,
        ...(time ? { time } : {}),
        description: clean(rec.description, 200),
        notes: clean(rec.notes, 500),
        createdAt: clean(rec.createdAt, 40),
      };

      if (key === 'incomes') {
        let sourceId = clean(rec.sourceId, 40);
        if (!srcIds.has(sourceId)) {
          add('warn', 'Income referred to an unknown source — moved to "Other"', where);
          sourceId = fallbackSrc();
          repaired++;
        }
        out.push({ ...base, sourceId, description: base.description || 'Income' } as Income);
        return;
      }

      if (key === 'settlements') {
        const fid = ensureFriend(clean(rec.friendId, 40), where);
        if (fid === 'me') { add('error', 'Skipped a settlement with no friend', where); return; }
        out.push({ ...base, friendId: fid, direction: rec.direction === 'toFriend' ? 'toFriend' : 'toMe' } as Settlement);
        return;
      }

      let categoryId = clean(rec.categoryId, 40);
      if (!catIds.has(categoryId)) {
        add('warn', 'Expense referred to an unknown category — moved to "Other"', where);
        categoryId = fallbackCat();
        repaired++;
      }
      const paymentType = (PAYMENT_TYPES.find((p) => p.id === rec.paymentType)?.id ?? 'other') as PaymentType;
      let paidBy: PersonId = clean(rec.paidBy, 40) || 'me';
      if (paidBy !== 'me') paidBy = ensureFriend(String(paidBy), where);

      let splits = Array.isArray(rec.splits)
        ? rec.splits
            .map((sp) => {
              if (!sp || typeof sp !== 'object') return null;
              const a = num(sp.amount);
              if (a === null || a < 0) return null;
              let pid: PersonId = clean(sp.personId, 40) || 'me';
              if (pid !== 'me') pid = ensureFriend(String(pid), where);
              return { personId: pid, amount: round2(a) };
            })
            .filter((s): s is { personId: PersonId; amount: number } => s !== null)
        : [];

      if (splits.length) {
        const total = round2(sum(splits, (x) => x.amount));
        if (Math.abs(total - base.amount) > 0.011) {
          const mine = splits.find((x) => x.personId === 'me');
          const diff = round2(base.amount - total);
          if (mine && round2(mine.amount + diff) >= 0) {
            mine.amount = round2(mine.amount + diff);
            add('warn', 'A split did not add up — your share was adjusted', where);
          } else {
            splits = [];
            add('warn', 'A split did not add up to the expense total — imported as a personal expense', where);
          }
          repaired++;
        }
        if (splits.length === 1 && splits[0].personId === 'me' && paidBy === 'me') splits = [];
      }

      out.push({
        ...base, categoryId, paymentType, paidBy, splits,
        description: base.description || 'Expense',
      } as Expense);
    });

    (state[key] as unknown as (Expense | Income | Settlement)[]) = out;
  }

  const counts: Record<string, number> = { budgets: Object.keys(state.budgets).length };
  for (const k of LISTS) counts[k] = state[k].length;

  let integrity: ValidationReport['integrity'] = 'none';
  if (envelope?.checksum) integrity = envelope.checksum === checksum(canonical(raw)) ? 'ok' : 'mismatch';
  if (integrity === 'mismatch') {
    add('warn', 'The file checksum does not match its contents — it may have been edited or partly corrupted. Everything readable was still imported.', 'file');
  }

  const total = counts['expenses'] + counts['incomes'] + counts['settlements'];
  if (!total && !counts['friends']) add('error', 'No usable records were found in this file', 'file');

  return {
    state, issues, counts, repaired, integrity, total,
    errors: issues.filter((x) => x.level === 'error').length,
    warnings: issues.filter((x) => x.level === 'warn').length,
  };
}

/* ============================================================
   Merge planning — computed before anything is written
   ============================================================ */
const dupKey = (kind: string, r: { date: string; amount: number; description?: string }): string =>
  [kind, r.date, round2(r.amount), (r.description ?? '').toLowerCase()].join('|');

export function plan(
  current: KanakState,
  incoming: KanakState,
  mode: 'merge' | 'replace',
  opts: MergeOptions = {},
): MergePlan {
  if (mode === 'replace') {
    return {
      mode,
      added: incoming.expenses.length + incoming.incomes.length + incoming.settlements.length,
      updated: 0,
      duplicates: 0,
      removed: current.expenses.length + current.incomes.length + current.settlements.length,
      newFriends: incoming.friends.length,
      newCategories: incoming.categories.length,
      result: incoming,
    };
  }

  const result: KanakState = JSON.parse(JSON.stringify(current));
  result.settings.demo = false;
  let added = 0, updated = 0, duplicates = 0, newFriends = 0, newCategories = 0;

  /* Reference data matches by id first, then by name — so an import never
     creates a second "Arjun". Incoming ids are remapped through to records. */
  const idMap = new Map<string, string>();
  const mergeList = (key: 'friends' | 'categories' | 'sources'): void => {
    const byId = new Map(result[key].map((x) => [x.id, x]));
    const byName = new Map(result[key].map((x) => [x.name.toLowerCase(), x]));
    for (const inc of incoming[key]) {
      const sameId = byId.get(inc.id);
      if (sameId) { idMap.set(inc.id, sameId.id); continue; }
      const sameName = byName.get(inc.name.toLowerCase());
      if (sameName) { idMap.set(inc.id, sameName.id); continue; }
      (result[key] as (Friend | Category)[]).push(inc);
      byId.set(inc.id, inc);
      byName.set(inc.name.toLowerCase(), inc);
      idMap.set(inc.id, inc.id);
      if (key === 'friends') newFriends++;
      else newCategories++;
    }
  };
  mergeList('friends');
  mergeList('categories');
  mergeList('sources');
  const remap = (id: string): string => (id && id !== 'me' && idMap.has(id) ? idMap.get(id)! : id);

  for (const [key] of RECORD_KINDS) {
    const list = result[key] as unknown as (Expense & Income & Settlement)[];
    const byId = new Map(list.map((x) => [x.id, x]));
    const dups = new Set(list.map((x) => dupKey(key, x)));

    for (const rawRec of incoming[key] as unknown as (Expense & Income & Settlement)[]) {
      const inc = JSON.parse(JSON.stringify(rawRec)) as Expense & Income & Settlement;
      if (key === 'expenses') {
        inc.categoryId = remap(inc.categoryId);
        inc.paidBy = remap(String(inc.paidBy));
        for (const s of inc.splits ?? []) s.personId = remap(String(s.personId));
      }
      if (key === 'incomes') inc.sourceId = remap(inc.sourceId);
      if (key === 'settlements') inc.friendId = remap(inc.friendId);

      const existing = byId.get(inc.id);
      if (existing) { Object.assign(existing, inc); updated++; continue; }
      if (dups.has(dupKey(key, inc)) && !opts.keepDuplicates) { duplicates++; continue; }
      list.push(inc);
      byId.set(inc.id, inc);
      dups.add(dupKey(key, inc));
      added++;
    }
  }

  for (const [k, v] of Object.entries(incoming.budgets ?? {})) {
    if (opts.overwriteBudgets || result.budgets[k] === undefined) result.budgets[k] = v;
  }
  if (opts.importSettings) {
    result.settings.currency = incoming.settings.currency;
    result.settings.budgetDefaults = incoming.settings.budgetDefaults;
    if (incoming.settings.name) result.settings.name = incoming.settings.name;
  }

  return { mode, added, updated, duplicates, removed: 0, newFriends, newCategories, result };
}

/** Kept for the day/month/year filename convention. */
export const monthDays = daysInMonth;
