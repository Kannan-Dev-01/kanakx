/**
 * Sample dataset — so a first run shows the app working rather than an
 * empty shell. Cleared by "Start fresh"; `settings.demo` marks it.
 */
import { Expense, Income, KanakState, Settlement, defaultState, uid } from '../domain/models';
import { daysInMonth, equalSplit, today } from '../domain/calc';

export function sampleState(): KanakState {
  const s = defaultState();
  s.settings.demo = true;
  s.settings.budgetDefaults = { day: 0, month: 35000, year: 0 };

  const colors = ['#22c9f5', '#1975fc', '#a855f7'];
  const friends = ['Arjun', 'Priya', 'Rahul'].map((name, i) => ({
    id: 'f-' + name.toLowerCase(),
    name,
    color: colors[i],
  }));
  s.friends = friends;
  const [arjun, priya, rahul] = friends.map((f) => f.id);

  // deterministic pseudo-random so the sample looks the same every run
  let seed = 20260922;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const ri = (a: number, b: number) => Math.round(a + rnd() * (b - a));
  const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];

  const now = new Date();
  const t = today();
  const months: string[] = [];
  for (let back = 2; back >= 0; back--) {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }

  /** A plausible hour for the kind of thing it is, so the day reads in order. */
  const timeFor = (categoryId: string, description: string): string => {
    const d = description.toLowerCase();
    let hour: number;
    if (/coffee|chai|tea|breakfast|dosa/.test(d)) hour = ri(7, 10);
    else if (/lunch|thali|biryani|brunch/.test(d)) hour = ri(12, 14);
    else if (/dinner|pizza|movie|swiggy|toit/.test(d)) hour = ri(19, 22);
    else if (/auto to office|metro/.test(d)) hour = ri(8, 10);
    else if (/uber home|rapido/.test(d)) hour = ri(18, 22);
    else if (categoryId === 'bills') hour = ri(10, 12);
    else if (categoryId === 'shopping') hour = ri(16, 20);
    else if (categoryId === 'health') hour = ri(8, 11);
    else hour = ri(9, 20);
    return `${String(hour).padStart(2, '0')}:${String(ri(0, 11) * 5).padStart(2, '0')}`;
  };

  const addExp = (e: Omit<Expense, 'id' | 'createdAt'>) => {
    if (e.date <= t) {
      const time = e.time ?? timeFor(e.categoryId, e.description);
      s.expenses.push({ ...e, time, id: uid(), createdAt: `${e.date}T${time}:00.000Z` });
    }
  };
  const addInc = (e: Omit<Income, 'id' | 'createdAt'>) => {
    if (e.date <= t) {
      const time = e.time ?? `${String(ri(9, 12)).padStart(2, '0')}:${String(ri(0, 11) * 5).padStart(2, '0')}`;
      s.incomes.push({ ...e, time, id: uid(), createdAt: `${e.date}T${time}:00.000Z` });
    }
  };
  const addSet = (e: Omit<Settlement, 'id' | 'createdAt'>) => {
    if (e.date <= t) {
      const time = e.time ?? `${String(ri(10, 21)).padStart(2, '0')}:${String(ri(0, 11) * 5).padStart(2, '0')}`;
      s.settlements.push({ ...e, time, id: uid(), createdAt: `${e.date}T${time}:00.000Z` });
    }
  };

  months.forEach((mk, mi) => {
    const [y, m] = mk.split('-').map(Number);
    const dim = daysInMonth(y, m);
    const D = (d: number) => `${mk}-${String(Math.min(d, dim)).padStart(2, '0')}`;
    const monthName = new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long' });

    addInc({ amount: 50000, description: `${monthName} salary`, date: D(1), sourceId: 'salary', notes: '' });
    if (mi !== 1) {
      addInc({ amount: ri(4000, 9000), description: 'Logo design for a client', date: D(ri(8, 20)), sourceId: 'freelance', notes: 'Paid via UPI' });
    }

    const base = (amount: number, description: string, date: string, categoryId: string, paymentType: Expense['paymentType']): Omit<Expense, 'id' | 'createdAt'> =>
      ({ amount, description, date, categoryId, paymentType, notes: '', paidBy: 'me', splits: [] });

    addExp(base(12000, 'Rent', D(2), 'bills', 'bank'));
    addExp(base(ri(1100, 1900), 'Electricity bill', D(5), 'bills', 'upi'));
    addExp(base(599, 'Mobile recharge', D(10), 'bills', 'upi'));
    addExp(base(199, 'Netflix', D(15), 'entertainment', 'card'));
    addExp(base(1500, 'Gym membership', D(3), 'health', 'upi'));

    for (let i = 0; i < 4; i++) {
      addExp(base(ri(600, 2200), pick(['Weekly groceries', 'Vegetables & fruit', 'BigBasket order', 'Supermarket run']), D(ri(1, dim)), 'food', pick(['upi', 'card'] as const)));
    }
    for (let i = 0; i < 6; i++) {
      addExp(base(ri(120, 380), pick(['Filter coffee', 'Chai & samosa', 'Cold coffee', 'Tea break']), D(ri(1, dim)), 'food', pick(['upi', 'cash'] as const)));
    }
    for (let i = 0; i < 7; i++) {
      addExp(base(ri(110, 420), pick(['Lunch near office', 'Biryani', 'Dosa breakfast', 'Swiggy order', 'Thali lunch']), D(ri(1, dim)), 'food', pick(['upi', 'cash', 'card'] as const)));
    }
    for (let i = 0; i < 7; i++) {
      addExp(base(ri(60, 450), pick(['Auto to office', 'Uber home', 'Metro card top-up', 'Rapido ride']), D(ri(1, dim)), 'travel', pick(['upi', 'cash'] as const)));
    }
    addExp(base(ri(1200, 2000), 'Petrol', D(ri(4, 26)), 'travel', 'card'));
    addExp(base(ri(1300, 3800), pick(['New sneakers', 'Kurta from FabIndia', 'Headphones', 'Books from Blossoms']), D(ri(6, 27)), 'shopping', 'card'));
    addExp(base(ri(280, 900), 'Pharmacy', D(ri(2, 27)), 'health', 'upi'));
    addExp(base(350, 'Haircut', D(ri(2, 27)), 'personal', 'cash'));

    // shared with friends
    addExp({ amount: 2400, description: 'Dinner at Meghana Foods', date: D(ri(5, 12)), categoryId: 'friends', paymentType: 'card', notes: 'Split 3 ways', paidBy: 'me', splits: equalSplit(2400, ['me', arjun, priya]) });
    addExp({ amount: 1000, description: 'Pizza night', date: D(ri(14, 22)), categoryId: 'food', paymentType: 'upi', notes: '', paidBy: arjun, splits: [{ personId: 'me', amount: 300 }, { personId: arjun, amount: 400 }, { personId: rahul, amount: 300 }] });
    addExp({ amount: 1800, description: 'Movie + popcorn', date: D(ri(16, 25)), categoryId: 'entertainment', paymentType: 'upi', notes: 'PVR Forum', paidBy: priya, splits: equalSplit(1800, ['me', priya, rahul]) });

    if (mi === 0) addExp({ amount: 6400, description: 'Coorg weekend homestay', date: D(19), categoryId: 'travel', paymentType: 'bank', notes: 'Booked for all four', paidBy: 'me', splits: equalSplit(6400, ['me', arjun, priya, rahul]) });
    if (mi === 1) addExp({ amount: 1450, description: 'Rahul’s birthday cake & gift', date: D(9), categoryId: 'friends', paymentType: 'upi', notes: '', paidBy: 'me', splits: equalSplit(1450, ['me', arjun, priya]) });
    if (mi === 2) addExp({ amount: 2100, description: 'Brunch at Toit', date: D(20), categoryId: 'friends', paymentType: 'card', notes: '', paidBy: 'me', splits: [{ personId: 'me', amount: 700 }, { personId: arjun, amount: 700 }, { personId: rahul, amount: 700 }] });
  });

  const settleMonth = months[1];
  addSet({ amount: 2900, date: `${settleMonth}-02`, friendId: arjun, direction: 'toMe', notes: 'GPay for last month' });
  addSet({ amount: 1800, date: `${settleMonth}-03`, friendId: priya, direction: 'toMe', notes: 'Coorg + dinner' });
  addSet({ amount: 1600, date: `${settleMonth}-04`, friendId: rahul, direction: 'toMe', notes: 'Coorg share' });
  addSet({ amount: 600, date: `${months[2]}-04`, friendId: priya, direction: 'toFriend', notes: 'Movie night' });

  return s;
}
