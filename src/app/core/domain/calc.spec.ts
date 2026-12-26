import { describe, expect, it } from 'vitest';

import { allTimeRange, equalSplit, friendBalanceAllTime, periodRange, shares, summarize } from './calc';
import { Expense, KanakState, Settlement, Split, defaultState } from './models';

/* ---------- small builders so each test reads as a story ---------- */

let seq = 0;
const expense = (amount: number, paidBy: string, splits: Split[] = [], date = '2026-12-10'): Expense => ({
  id: `e${++seq}`,
  amount,
  description: 'Test bill',
  date,
  categoryId: 'food',
  paymentType: 'cash',
  notes: '',
  paidBy,
  splits,
});

const settlement = (amount: number, friendId: string, direction: Settlement['direction']): Settlement => ({
  id: `s${++seq}`,
  amount,
  date: '2026-12-12',
  friendId,
  direction,
  notes: '',
});

const stateWith = (expenses: Expense[], settlements: Settlement[] = []): KanakState => ({
  ...defaultState(),
  friends: [
    { id: 'arjun', name: 'Arjun', color: '#22c9f5' },
    { id: 'priya', name: 'Priya', color: '#1975fc' },
  ],
  expenses,
  settlements,
});

const total = (parts: { amount: number }[]) => Math.round(parts.reduce((t, p) => t + p.amount, 0) * 100) / 100;
const december = periodRange('month', '2026-12-01');

/* ---------- equalSplit ---------- */

describe('equalSplit', () => {
  it('splits ₹100 three ways without losing a paisa', () => {
    const parts = equalSplit(100, ['me', 'arjun', 'priya']);
    expect(parts.map((p) => p.amount)).toEqual([33.34, 33.33, 33.33]);
    expect(total(parts)).toBe(100);
  });

  it('gives each leftover paisa to the next person in order', () => {
    expect(equalSplit(10, ['me', 'arjun', 'priya']).map((p) => p.amount)).toEqual([3.34, 3.33, 3.33]);
    expect(equalSplit(0.05, ['me', 'arjun', 'priya']).map((p) => p.amount)).toEqual([0.02, 0.02, 0.01]);
  });

  it('always adds back up to the bill', () => {
    for (const bill of [1, 99.99, 1200, 2500.5, 98685.34]) {
      for (const people of [1, 2, 3, 4, 7]) {
        const ids = Array.from({ length: people }, (_, i) => `p${i}`);
        expect(total(equalSplit(bill, ids))).toBe(bill);
      }
    }
  });

  it('returns no parts when nobody is in the split', () => {
    expect(equalSplit(500, [])).toEqual([]);
  });
});

/* ---------- shares ---------- */

describe('shares', () => {
  it('counts the whole bill as mine when there are no splits', () => {
    const s = shares(expense(450, 'me'));
    expect(s.myShare).toBe(450);
    expect(s.paidForFriends).toBe(0);
    expect(s.involvesFriends).toBe(false);
  });

  it('counts only my share when I paid for friends', () => {
    const s = shares(expense(1200, 'me', equalSplit(1200, ['me', 'arjun', 'priya'])));
    expect(s.myShare).toBe(400);
    expect(s.paidForFriends).toBe(800);
    expect(s.friendsOwe).toEqual({ arjun: 400, priya: 400 });
    expect(s.iOwe).toEqual({});
  });

  it('handles an uneven split', () => {
    const s = shares(expense(1000, 'me', [
      { personId: 'me', amount: 200 },
      { personId: 'arjun', amount: 500 },
      { personId: 'priya', amount: 300 },
    ]));
    expect(s.myShare).toBe(200);
    expect(s.friendsOwe).toEqual({ arjun: 500, priya: 300 });
  });

  it('records what I owe when a friend paid', () => {
    const s = shares(expense(900, 'arjun', equalSplit(900, ['me', 'arjun', 'priya'])));
    expect(s.myShare).toBe(300);
    expect(s.iOwe).toEqual({ arjun: 300 });
    expect(s.paidForFriends).toBe(0);
    expect(s.friendsOwe).toEqual({});
  });

  it('is not my spending when I paid but am not in the split', () => {
    const s = shares(expense(600, 'me', [{ personId: 'arjun', amount: 600 }]));
    expect(s.myShare).toBe(0);
    expect(s.paidForFriends).toBe(600);
  });
});

/* ---------- summarize: what the screens show ---------- */

describe('summarize', () => {
  it('moves spending by my share only and money owed by the rest', () => {
    const before = summarize(stateWith([expense(5000, 'me')]), december);
    const after = summarize(
      stateWith([expense(5000, 'me'), expense(1200, 'me', equalSplit(1200, ['me', 'arjun', 'priya']))]),
      december,
    );
    expect(after.spent - before.spent).toBe(400);
    expect(after.friendsOwe - before.friendsOwe).toBe(800);
    expect(after.outOfPocket - before.outOfPocket).toBe(1200);
  });

  it('counts an edited expense once, at its new value', () => {
    const original = expense(1200, 'me', equalSplit(1200, ['me', 'arjun', 'priya']));
    const edited: Expense = { ...original, amount: 600, splits: equalSplit(600, ['me', 'arjun']) };
    // StateService.upsert replaces a record by id; do the same here.
    const s = summarize(stateWith([edited]), december);
    expect(s.expenses).toHaveLength(1);
    expect(s.spent).toBe(300);
    expect(s.friends['arjun'].owesMe).toBe(300);
    expect(s.friends['priya'].owesMe).toBe(0);
  });

  it('keeps totals unchanged when a friend is removed', () => {
    const exp = [expense(1200, 'me', equalSplit(1200, ['me', 'arjun', 'priya']))];
    const withFriend = summarize(stateWith(exp), december);
    const state = stateWith(exp);
    const removed = summarize({ ...state, friends: state.friends.filter((f) => f.id !== 'priya') }, december);
    expect(removed.spent).toBe(withFriend.spent);
    expect(removed.friendsOwe).toBe(withFriend.friendsOwe);
    expect(removed.friends['priya'].owesMe).toBe(400);
  });

  it('leaves out records from other months', () => {
    const s = summarize(stateWith([expense(700, 'me', [], '2026-11-30'), expense(300, 'me')]), december);
    expect(s.spent).toBe(300);
  });
});

/* ---------- settlements ---------- */

describe('friend balance after settlements', () => {
  const owed = [expense(1200, 'me', equalSplit(1200, ['me', 'arjun', 'priya']))];

  it('drops to zero when the friend pays me back', () => {
    const state = stateWith(owed, [settlement(400, 'arjun', 'toMe')]);
    expect(friendBalanceAllTime(state, 'arjun').net).toBe(0);
    expect(friendBalanceAllTime(state, 'priya').net).toBe(400);
  });

  it('returns to the earlier balance when a settlement is reversed', () => {
    const before = friendBalanceAllTime(stateWith(owed), 'arjun').net;
    const reversed = stateWith(owed, [settlement(400, 'arjun', 'toMe'), settlement(400, 'arjun', 'toFriend')]);
    expect(friendBalanceAllTime(reversed, 'arjun').net).toBe(before);
    const deleted = stateWith(owed, []);
    expect(friendBalanceAllTime(deleted, 'arjun').net).toBe(before);
  });

  it('nets what I owe a friend against what they owe me', () => {
    const state = stateWith([...owed, expense(900, 'arjun', equalSplit(900, ['me', 'arjun', 'priya']))]);
    const arjun = summarize(state, allTimeRange()).friends['arjun'];
    expect(arjun.owesMe).toBe(400);
    expect(arjun.iOwe).toBe(300);
    expect(arjun.net).toBe(100);
  });
});
