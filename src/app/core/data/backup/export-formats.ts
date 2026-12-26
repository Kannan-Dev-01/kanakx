/**
 * Export renderers: CSV, Excel, PDF and a PNG summary card.
 *
 * The Excel and PDF writers are bundled (not CDN-loaded) so the app keeps
 * working with no network, and they are dynamically imported so they only
 * cost download time when someone actually exports.
 */
import {
  Expense, Income, KanakState, PAYMENT_TYPES, Settlement,
} from '../../domain/models';
import * as calc from '../../domain/calc';
import { FeedRow, PeriodRange, Summary } from '../../domain/calc';

/* ============================================================
   Dataset — one filtered, flattened view every format renders
   ============================================================ */
export interface ExportFilters {
  period: 'selected' | 'all' | 'custom';
  from?: string;
  to?: string;
  expenses: boolean;
  income: boolean;
  settlements: boolean;
  show: 'all' | 'personal' | 'shared';
  person: string;
  category: string;
}

export interface ExportRow {
  date: string;
  time: string;
  type: 'Expense' | 'Income' | 'Settlement';
  description: string;
  category: string;
  amount: number;
  share: number;
  paidBy: string;
  split: string;
  payment: string;
  notes: string;
}

export interface ExportDataset {
  range: PeriodRange;
  rows: ExportRow[];
  totals: {
    spent: number; income: number; paidForFriends: number; friendsOwe: number;
    iOwe: number; received: number; paid: number; outOfPocket: number;
    net: number; budget: number; remaining: number;
  };
  categories: { name: string; amount: number; pct: number; color: string }[];
  friends: { id: string; name: string; owesMe: number; iOwe: number; received: number; paid: number; net: number }[];
  filters: string[];
  fileBase: string;
}

/** Light-mode series colours — an export is read on paper or in Excel. */
const LIGHT_SERIES: Record<number, string> = {
  1: '#2a78d6', 2: '#eb6834', 3: '#1baf7a', 4: '#eda100',
  5: '#e87ba4', 6: '#008300', 7: '#4a3aa7', 8: '#e34948', 0: '#b6bbc7',
};

export function buildDataset(state: KanakState, filters: ExportFilters, summarize: (r: PeriodRange) => Summary, selected: PeriodRange): ExportDataset {
  let range: PeriodRange;
  if (filters.period === 'all') {
    range = calc.allTimeRange();
  } else if (filters.period === 'custom') {
    const a = filters.from || '0000-01-01';
    const b = filters.to || '9999-12-31';
    const start = a <= b ? a : b;
    const end = a <= b ? b : a;
    range = {
      mode: 'custom', start, end,
      label: `${calc.fmtDate(start)} – ${calc.fmtDate(end)}`,
      short: 'Custom range',
    };
  } else {
    range = selected;
  }

  const s = summarize(range);
  let feed: FeedRow[] = calc.feed(s).slice().reverse(); // oldest first

  feed = feed.filter((r) =>
    r.kind === 'expense' ? filters.expenses : r.kind === 'income' ? filters.income : filters.settlements,
  );
  if (filters.show === 'personal') {
    feed = feed.filter((r) => r.kind !== 'expense' || !calc.shares(r.rec as Expense).involvesFriends);
  }
  if (filters.show === 'shared') {
    feed = feed.filter((r) => r.kind !== 'expense' || calc.shares(r.rec as Expense).involvesFriends);
  }
  if (filters.person !== 'all') {
    feed = feed.filter(
      (r) =>
        (r.kind === 'expense' &&
          ((r.rec as Expense).paidBy === filters.person ||
            ((r.rec as Expense).splits ?? []).some((x) => x.personId === filters.person))) ||
        (r.kind === 'settlement' && (r.rec as Settlement).friendId === filters.person),
    );
  }
  if (filters.category !== 'all') {
    feed = feed.filter((r) => r.kind !== 'expense' || (r.rec as Expense).categoryId === filters.category);
  }

  const cat = (id: string) => state.categories.find((c) => c.id === id) ?? { id, name: 'Uncategorised', icon: '', color: 0 };
  const src = (id: string) => state.sources.find((c) => c.id === id) ?? { id, name: 'Other', icon: '', color: 0 };
  const friendName = (id: string) => state.friends.find((f) => f.id === id)?.name ?? 'Unknown';
  const personName = (id: string) => (id === 'me' ? 'You' : friendName(id));
  const fmtNum = (n: number) => calc.formatMoney(state, n);

  const t = {
    spent: 0, income: 0, paidForFriends: 0, friendsOwe: 0, iOwe: 0,
    received: 0, paid: 0, outOfPocket: 0, net: 0, budget: 0, remaining: 0,
  };
  const byCat: Record<string, number> = {};
  const friends: Record<string, ExportDataset['friends'][number]> = {};
  const fr = (id: string) =>
    (friends[id] ??= { id, name: friendName(id), owesMe: 0, iOwe: 0, received: 0, paid: 0, net: 0 });

  const rows: ExportRow[] = feed.map((r) => {
    if (r.kind === 'expense') {
      const e = r.rec as Expense;
      const sh = calc.shares(e);
      const c = cat(e.categoryId);
      t.spent += sh.myShare;
      t.paidForFriends += sh.paidForFriends;
      if (!e.paidBy || e.paidBy === 'me') t.outOfPocket += e.amount;
      byCat[e.categoryId] = (byCat[e.categoryId] ?? 0) + sh.myShare;
      for (const [id, a] of Object.entries(sh.friendsOwe)) { fr(id).owesMe += a; t.friendsOwe += a; }
      for (const [id, a] of Object.entries(sh.iOwe)) { fr(id).iOwe += a; t.iOwe += a; }
      return {
        date: e.date, time: calc.normalizeTime(e.time), type: 'Expense',
        description: e.description || c.name,
        category: c.name,
        amount: e.amount,
        share: calc.round2(sh.myShare),
        paidBy: personName(String(e.paidBy ?? 'me')),
        split: (e.splits ?? []).length
          ? e.splits.map((sp) => `${personName(String(sp.personId))} ${fmtNum(sp.amount)}`).join('; ')
          : '',
        payment: PAYMENT_TYPES.find((p) => p.id === e.paymentType)?.label ?? 'Other',
        notes: e.notes ?? '',
      };
    }
    if (r.kind === 'income') {
      const i = r.rec as Income;
      t.income += i.amount;
      const so = src(i.sourceId);
      return {
        date: i.date, time: calc.normalizeTime(i.time), type: 'Income', description: i.description || so.name, category: so.name,
        amount: i.amount, share: i.amount, paidBy: '', split: '', payment: '', notes: i.notes ?? '',
      };
    }
    const st = r.rec as Settlement;
    const f = fr(st.friendId);
    const toMe = st.direction === 'toMe';
    if (toMe) { f.received += st.amount; t.received += st.amount; }
    else { f.paid += st.amount; t.paid += st.amount; }
    return {
      date: st.date, time: calc.normalizeTime(st.time), type: 'Settlement',
      description: toMe ? `${f.name} paid you` : `You paid ${f.name}`,
      category: 'Settlement', amount: st.amount, share: 0,
      paidBy: toMe ? f.name : 'You', split: '', payment: '', notes: st.notes ?? '',
    };
  });

  for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] = calc.round2(t[k]);
  t.net = calc.round2(t.friendsOwe - t.iOwe - t.received + t.paid);
  t.budget = range.mode === 'all' || range.mode === 'custom' ? 0 : s.budget;
  t.remaining = calc.round2(t.budget - t.spent);

  const categories = Object.entries(byCat)
    .map(([id, amount]) => {
      const c = cat(id);
      return {
        name: c.name,
        amount: calc.round2(amount),
        pct: t.spent ? (amount / t.spent) * 100 : 0,
        color: LIGHT_SERIES[c.color] ?? LIGHT_SERIES[0],
      };
    })
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const friendList = Object.values(friends)
    .map((f) => ({ ...f, net: calc.round2(f.owesMe - f.iOwe - f.received + f.paid) }))
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));

  const desc: string[] = [];
  if (!filters.expenses || !filters.income || !filters.settlements) {
    desc.push([filters.expenses && 'expenses', filters.income && 'income', filters.settlements && 'settlements']
      .filter(Boolean).join(' + ') || 'nothing');
  }
  if (filters.show !== 'all') desc.push(filters.show === 'personal' ? 'personal only' : 'shared with friends');
  if (filters.person !== 'all') desc.push(`with ${friendName(filters.person)}`);
  if (filters.category !== 'all') desc.push(`category: ${cat(filters.category).name}`);

  const fileBase =
    'kanakx-' +
    (range.mode === 'all' ? 'all-time'
      : range.mode === 'custom' ? `${range.start}_to_${range.end}`
      : range.mode === 'day' ? range.start
      : range.mode === 'year' ? range.start.slice(0, 4)
      : range.start.slice(0, 7));

  return { range, rows, totals: t, categories, friends: friendList, filters: desc, fileBase };
}

/* ============================================================
   Shared pieces
   ============================================================ */
export const COLUMNS: [keyof ExportRow, string][] = [
  ['date', 'Date'], ['time', 'Time'], ['type', 'Type'], ['description', 'Description'],
  ['category', 'Category / source'], ['amount', 'Total amount'], ['share', 'Your share'],
  ['paidBy', 'Paid by'], ['split', 'Split'], ['payment', 'Payment'], ['notes', 'Notes'],
];

function summaryPairs(ds: ExportDataset): [string, string | number][] {
  const t = ds.totals;
  const out: [string, string | number][] = [
    ['Period', ds.range.label],
    ['Records', ds.rows.length],
    ['Total income', t.income],
    ['Total expenses (your share)', t.spent],
    ['Net after spending', calc.round2(t.income - t.spent)],
  ];
  if (t.budget) out.push(['Budget', t.budget], ['Remaining budget', t.remaining]);
  out.push(
    ['Paid for friends', t.paidForFriends],
    ['Friends owe you', t.friendsOwe],
    ['You owe friends', t.iOwe],
    ['Payments received', t.received],
    ['Payments made', t.paid],
    ['Net friend balance', t.net],
  );
  if (ds.filters.length) out.push(['Filters', ds.filters.join('; ')]);
  return out;
}

/* ============================================================
   CSV
   ============================================================ */
const cell = (v: unknown): string => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCSV(ds: ExportDataset): string {
  const lines: string[] = [];
  lines.push(`KanakX export,${cell(ds.range.label)}`);
  for (const [k, v] of summaryPairs(ds)) lines.push(`${cell(k)},${cell(v)}`);
  lines.push('');
  lines.push('Category,Amount,Share %');
  for (const c of ds.categories) lines.push(`${cell(c.name)},${c.amount},${c.pct.toFixed(1)}`);
  lines.push('');
  if (ds.friends.length) {
    lines.push('Friend,They owe you,You owe them,Paid to you,You paid,Final (+ they pay you / - you pay)');
    for (const f of ds.friends) {
      lines.push(`${cell(f.name)},${calc.round2(f.owesMe)},${calc.round2(f.iOwe)},${calc.round2(f.received)},${calc.round2(f.paid)},${f.net}`);
    }
    lines.push('');
  }
  lines.push(COLUMNS.map((c) => cell(c[1])).join(','));
  for (const r of ds.rows) lines.push(COLUMNS.map((c) => cell(r[c[0]])).join(','));
  return lines.join('\r\n');
}

/* ============================================================
   Excel — SheetJS, loaded on demand
   ============================================================ */
export async function toXLSX(ds: ExportDataset): Promise<Blob> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  const summary = XLSX.utils.aoa_to_sheet([['KanakX export', ds.range.label], [], ...summaryPairs(ds)]);
  summary['!cols'] = [{ wch: 30 }, { wch: 42 }];
  XLSX.utils.book_append_sheet(wb, summary, 'Summary');

  const tx = XLSX.utils.aoa_to_sheet([
    COLUMNS.map((c) => c[1]),
    ...ds.rows.map((r) => COLUMNS.map((c) => r[c[0]])),
  ]);
  tx['!cols'] = [12, 8, 11, 34, 20, 13, 13, 12, 34, 10, 30].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, tx, 'Transactions');

  const cats = XLSX.utils.aoa_to_sheet([
    ['Category', 'Amount', 'Share %'],
    ...ds.categories.map((c) => [c.name, c.amount, Number(c.pct.toFixed(1))]),
  ]);
  cats['!cols'] = [{ wch: 22 }, { wch: 14 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, cats, 'Categories');

  const fr = XLSX.utils.aoa_to_sheet([
    ['Friend', 'They owe you', 'You owe them', 'Paid to you', 'You paid', 'Final (+ they pay you)'],
    ...ds.friends.map((f) => [f.name, calc.round2(f.owesMe), calc.round2(f.iOwe), calc.round2(f.received), calc.round2(f.paid), f.net]),
  ]);
  fr['!cols'] = [{ wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 13 }, { wch: 12 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, fr, 'Friends');

  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/* ============================================================
   PDF — jsPDF + autotable, loaded on demand
   ============================================================ */
interface jsPDFDoc {
  internal: { pageSize: { getWidth(): number; getHeight(): number } };
  setFillColor(r: number, g: number, b: number): void;
  rect(x: number, y: number, w: number, h: number, style: string): void;
  setTextColor(r: number, g: number, b: number): void;
  setFont(name: string, style: string): void;
  setFontSize(n: number): void;
  text(t: string, x: number, y: number, o?: Record<string, unknown>): void;
  getNumberOfPages(): number;
  output(type: string): Blob;
  lastAutoTable: { finalY: number };
}
export async function toPDF(ds: ExportDataset, currencyCode: string): Promise<Blob> {
  // Bundlers pick different builds of these packages, so accept either the
  // named/default export or the plugin form registered on the document.
  const pdfMod = (await import('jspdf')) as unknown as Record<string, unknown>;
  const JsPDFCtor = (pdfMod['jsPDF'] ??
    (pdfMod['default'] as Record<string, unknown> | undefined)?.['jsPDF'] ??
    pdfMod['default']) as new (o: Record<string, unknown>) => jsPDFDoc;
  const atMod = (await import('jspdf-autotable')) as unknown as Record<string, unknown>;
  const atDefault = (atMod['default'] ?? atMod['autoTable']) as unknown;
  const autoTable: (doc: jsPDFDoc, options: Record<string, unknown>) => void =
    typeof atDefault === 'function'
      ? (atDefault as (doc: jsPDFDoc, options: Record<string, unknown>) => void)
      : (d, o) => (d as unknown as { autoTable: (o: Record<string, unknown>) => void }).autoTable(o);

  const doc = new JsPDFCtor({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const M = 40;
  // jsPDF's built-in fonts have no rupee glyph, so amounts are written as
  // plain grouped numbers and the currency is named once, in the header.
  const plain = (n: number) =>
    new Intl.NumberFormat('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })
      .format(n);
  /** jsPDF's built-in fonts are Latin-1: anything outside it (₹, emoji)
   *  renders as a wrong glyph, so it is dropped from free text. */
  const safe = (v: unknown) => String(v ?? '').replace(/[^\x20-\xFF]/g, '').replace(/\s+/g, ' ').trim();

  doc.setFillColor(7, 11, 20);
  doc.rect(0, 0, W, 76, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('KanakX', M, 34);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'normal');
  doc.text(ds.range.label, M, 54);
  doc.setFontSize(8);
  doc.setTextColor(190, 200, 220);
  const meta = `All amounts in ${currencyCode} · generated ${new Date().toLocaleString('en-IN')}${ds.filters.length ? ' · ' + ds.filters.join(' · ') : ''}`;
  doc.text(meta, W - M, 54, { align: 'right', maxWidth: W / 2 });

  doc.setTextColor(20, 26, 38);
  let y = 100;

  autoTable(doc, {
    startY: y,
    head: [['Summary', '']],
    body: summaryPairs(ds).map(([k, v]) => [k, typeof v === 'number' ? plain(v) : String(v)]),
    theme: 'plain',
    headStyles: { fontStyle: 'bold', fontSize: 11, textColor: [20, 26, 38] },
    styles: { fontSize: 9, cellPadding: 3 },
    columnStyles: { 0: { cellWidth: 200, textColor: [100, 110, 130] }, 1: { fontStyle: 'bold' } },
    margin: { left: M, right: M },
  });
  y = doc.lastAutoTable.finalY + 22;

  if (ds.categories.length) {
    autoTable(doc, {
      startY: y,
      head: [['Spending by category', '%', 'Amount']],
      body: ds.categories.map((c) => [safe(c.name), c.pct.toFixed(1) + '%', plain(c.amount)]),
      foot: [['Total', '100%', plain(ds.totals.spent)]],
      theme: 'striped',
      headStyles: { fillColor: [25, 117, 252], textColor: 255, fontSize: 9 },
      footStyles: { fillColor: [240, 243, 250], textColor: [20, 26, 38], fontStyle: 'bold' },
      styles: { fontSize: 9, cellPadding: 4 },
      columnStyles: { 1: { halign: 'right', cellWidth: 60 }, 2: { halign: 'right', cellWidth: 90 } },
      margin: { left: M, right: M },
    });
    y = doc.lastAutoTable.finalY + 22;
  }

  if (ds.friends.length) {
    autoTable(doc, {
      startY: y,
      head: [['Friend', 'They owe you', 'You owe them', 'Paid to you', 'You paid', 'Final']],
      body: ds.friends.map((f) => [
        safe(f.name), plain(f.owesMe), plain(f.iOwe), plain(f.received), plain(f.paid),
        f.net > 0 ? `${safe(f.name)} pays you ${plain(f.net)}` : f.net < 0 ? `You pay ${plain(-f.net)}` : 'Settled',
      ]),
      theme: 'striped',
      headStyles: { fillColor: [168, 84, 247], textColor: 255, fontSize: 9 },
      styles: { fontSize: 9, cellPadding: 4 },
      columnStyles: {
        1: { halign: 'right' }, 2: { halign: 'right' },
        3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right', fontStyle: 'bold' },
      },
      margin: { left: M, right: M },
    });
    y = doc.lastAutoTable.finalY + 22;
  }

  autoTable(doc, {
    startY: y,
    head: [[`Transactions (${ds.rows.length})`, 'Category', 'Paid by / split', 'Amount', 'Your share']],
    body: ds.rows.map((r) => [
      `${calc.fmtDate(r.date, { day: 'numeric', month: 'short', year: '2-digit' })}${r.time ? ' ' + r.time : ''}  ${safe(r.description)}`,
      safe(r.type === 'Expense' ? r.category : r.type),
      // the split string carries the currency symbol — strip it here
      safe(r.split ? `${r.paidBy} paid - ${r.split}` : r.paidBy),
      (r.type === 'Income' ? '+' : r.type === 'Settlement' ? '' : '-') + plain(r.amount),
      r.type === 'Expense' ? plain(r.share) : '',
    ]),
    theme: 'striped',
    headStyles: { fillColor: [34, 201, 245], textColor: [7, 11, 20], fontSize: 9 },
    styles: { fontSize: 8, cellPadding: 3.5, overflow: 'linebreak' },
    columnStyles: {
      // A4 is 595pt wide; 40pt margins leave 515pt for the table.
      0: { cellWidth: 190 }, 1: { cellWidth: 70 }, 2: { cellWidth: 115, textColor: [110, 120, 140] },
      3: { halign: 'right', cellWidth: 60 }, 4: { halign: 'right', cellWidth: 60 },
    },
    margin: { left: M, right: M },
    didDrawPage: () => {
      const page = doc.getNumberOfPages();
      doc.setFontSize(7.5);
      doc.setTextColor(150, 160, 180);
      doc.text(
        `KanakX · amounts in ${currencyCode} · expenses show your share, not the whole bill`,
        M, doc.internal.pageSize.getHeight() - 20,
      );
      doc.text(String(page), W - M, doc.internal.pageSize.getHeight() - 20, { align: 'right' });
    },
  });

  return doc.output('blob');
}

/* ============================================================
   PNG summary card — drawn on a canvas, no library
   ============================================================ */
export function toPNG(ds: ExportDataset, money: (n: number) => string, symbol: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const S = 2, W = 1080, PAD = 56;
    const rowsShown = ds.rows.slice().reverse().slice(0, 45);
    const catN = Math.min(ds.categories.length, 8);
    const H =
      300 + 2 * 122 +
      (catN ? 70 + catN * 40 : 0) +
      (ds.friends.length ? 70 + ds.friends.length * 40 : 0) +
      90 + rowsShown.length * 36 + (ds.rows.length > rowsShown.length ? 40 : 0) + 90;

    const c = document.createElement('canvas');
    c.width = W * S;
    c.height = H * S;
    const g = c.getContext('2d');
    if (!g) return reject(new Error('canvas unavailable'));
    g.scale(S, S);

    const font = '"Manrope", system-ui, -apple-system, "Segoe UI", sans-serif';
    const rr = (x: number, y: number, w: number, h: number, r: number, fill: string) => {
      g.beginPath();
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    };
    const text = (
      s: string, x: number, y: number,
      o: { size?: number; weight?: number; color?: string; align?: CanvasTextAlign; max?: number } = {},
    ) => {
      g.font = `${o.weight ?? 500} ${o.size ?? 15}px ${font}`;
      g.fillStyle = o.color ?? '#141a26';
      g.textAlign = o.align ?? 'left';
      g.textBaseline = 'alphabetic';
      let str = String(s);
      if (o.max) while (g.measureText(str).width > o.max && str.length > 3) str = str.slice(0, -2) + '…';
      g.fillText(str, x, y);
    };

    g.fillStyle = '#f4f6fb';
    g.fillRect(0, 0, W, H);

    // header in the brand gradient
    const grad = g.createLinearGradient(0, 0, W, 150);
    grad.addColorStop(0, '#22c9f5');
    grad.addColorStop(0.5, '#1975fc');
    grad.addColorStop(1, '#a855f7');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, 150);
    rr(PAD, 44, 52, 52, 15, 'rgba(255,255,255,.22)');
    text(symbol, PAD + 26, 82, { size: 28, weight: 800, color: '#fff', align: 'center' });
    text('KanakX', PAD + 70, 70, { size: 30, weight: 800, color: '#fff' });
    text(ds.range.label, PAD + 70, 100, { size: 17, weight: 600, color: 'rgba(255,255,255,.94)' });
    text(
      `Generated ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}${ds.filters.length ? ' · ' + ds.filters.join(' · ') : ''}`,
      W - PAD, 100, { size: 13, color: 'rgba(255,255,255,.88)', align: 'right', max: 500 },
    );

    let y = 178;
    const t = ds.totals;
    const tiles: [string, number | string, string][] = [
      ['Total income', t.income, '#0f9e73'],
      ['Total expenses', t.spent, '#141a26'],
      [t.budget ? (t.remaining < 0 ? 'Over budget' : 'Remaining budget') : 'Net after spending',
        t.budget ? Math.abs(t.remaining) : calc.round2(t.income - t.spent),
        t.budget && t.remaining < 0 ? '#d93a5c' : '#141a26'],
      ['Paid for friends', t.paidForFriends, '#141a26'],
      ['Friends owe you', t.friendsOwe, '#0f9e73'],
      ['You owe friends', t.iOwe, '#d93a5c'],
      ['Net friend balance', Math.abs(t.net), t.net > 0 ? '#0f9e73' : t.net < 0 ? '#d93a5c' : '#141a26'],
      ['Records', String(ds.rows.length), '#141a26'],
    ];
    const tw = (W - PAD * 2 - 14 * 3) / 4;
    tiles.forEach((tl, i) => {
      const x = PAD + (i % 4) * (tw + 14);
      const yy = y + Math.floor(i / 4) * 122;
      rr(x, yy, tw, 108, 16, '#ffffff');
      text(tl[0], x + 18, yy + 34, { size: 13, weight: 700, color: '#7b879e' });
      text(typeof tl[1] === 'string' ? tl[1] : money(tl[1]), x + 18, yy + 78, { size: 26, weight: 800, color: tl[2], max: tw - 36 });
    });
    y += 2 * 122 + 10;

    const section = (title: string) => { text(title, PAD, y + 26, { size: 18, weight: 800 }); y += 46; };

    if (catN) {
      section('Where the money went');
      for (const cat of ds.categories.slice(0, catN)) {
        const barW = W - PAD * 2 - 330;
        text(cat.name, PAD, y + 20, { size: 14, weight: 700, max: 150 });
        rr(PAD + 160, y + 8, barW, 14, 7, '#e3e8f2');
        rr(PAD + 160, y + 8, Math.max(14, (barW * cat.pct) / 100), 14, 7, cat.color);
        text(`${cat.pct.toFixed(cat.pct < 10 ? 1 : 0)}%`, PAD + 160 + barW + 50, y + 20, { size: 13, color: '#7b879e', align: 'right' });
        text(money(cat.amount), W - PAD, y + 20, { size: 14, weight: 700, align: 'right' });
        y += 40;
      }
      y += 24;
    }

    if (ds.friends.length) {
      section('Friend settlement');
      for (const f of ds.friends) {
        const even = Math.abs(f.net) < 0.005;
        const owed = f.net > 0;
        rr(PAD, y, W - PAD * 2, 32, 10, even ? '#e9edf6' : owed ? 'rgba(15,158,115,.14)' : 'rgba(217,58,92,.12)');
        text(even ? `${f.name} — all settled` : owed ? `${f.name}  →  You` : `You  →  ${f.name}`, PAD + 16, y + 21, { size: 14, weight: 700 });
        text(even ? money(0) : money(Math.abs(f.net)), W - PAD - 16, y + 21, {
          size: 15, weight: 800, align: 'right',
          color: even ? '#7b879e' : owed ? '#0f9e73' : '#d93a5c',
        });
        y += 40;
      }
      y += 24;
    }

    section(`Transactions (${ds.rows.length})`);
    text('Date', PAD, y + 12, { size: 11, weight: 700, color: '#7b879e' });
    text('Description', PAD + 110, y + 12, { size: 11, weight: 700, color: '#7b879e' });
    text('Category', PAD + 560, y + 12, { size: 11, weight: 700, color: '#7b879e' });
    text('Amount', W - PAD, y + 12, { size: 11, weight: 700, color: '#7b879e', align: 'right' });
    y += 26;

    rowsShown.forEach((r, i) => {
      if (i % 2 === 0) rr(PAD - 10, y - 2, W - PAD * 2 + 20, 34, 8, '#ffffff');
      text(calc.fmtDate(r.date, { day: 'numeric', month: 'short' }), PAD, y + 21, { size: 13, color: '#7b879e' });
      text(r.description, PAD + 110, y + 21, { size: 14, weight: 600, max: 430 });
      text(r.type === 'Expense' ? r.category : r.type, PAD + 560, y + 21, { size: 13, color: '#7b879e', max: 220 });
      text(
        `${r.type === 'Income' ? '+' : r.type === 'Settlement' ? '' : '−'}${money(r.type === 'Expense' ? r.share : r.amount)}`,
        W - PAD, y + 21,
        { size: 14, weight: 700, align: 'right', color: r.type === 'Income' ? '#0f9e73' : '#141a26' },
      );
      y += 36;
    });
    if (ds.rows.length > rowsShown.length) {
      text(`+ ${ds.rows.length - rowsShown.length} more — export Excel or PDF for the full list`, PAD, y + 22, { size: 13, color: '#7b879e' });
      y += 40;
    }
    text('Expenses show your share · friend balance = owed to you − owed by you − received + paid', PAD, H - 30, { size: 12, color: '#99a3b8' });

    c.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('toBlob failed'))), 'image/png');
  });
}
