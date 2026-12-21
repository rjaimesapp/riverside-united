// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { total, upcoming, results, record, squad, matchProblem, playerInUse, numberProblem, forVisitors, who, standings, openNumbers, arrival, stakes } from './stats.js';
import { lock, unlock } from './lock.js';
import { outdated } from './stamp.mjs';

const data = {
  team: { fee: 100 },
  players: [{ id: 'b', name: 'Bo' }, { id: 'a', name: 'Al' }, { id: 'c', name: 'Cy' }],
  matches: [
    { date: '2026-03-01', us: 3, them: 1, stats: { a: { g: 2 }, b: { g: 1, a: 2 } } },
    { date: '2026-03-08', us: 0, them: 0 },
    { date: '2026-03-15', us: 1, them: 2, stats: { a: { g: 1 } } },
    { date: '2026-04-05', time: '19:00' },
    { date: '2026-04-05', time: '09:00' },
  ],
  payments: [{ player: 'a', amount: 33.33 }, { player: 'a', amount: 33.33 }, { player: 'a', amount: 33.34 }, { player: 'b', amount: 120 }],
};

test('arrive 40 minutes before kick-off', () => assert.deepEqual(['13:10', '16:50', '14:00', '09:05'].map(arrival), ['12:30', '16:10', '13:20', '08:25']));

test('money adds up exactly', () => assert.equal(total([{ amount: 0.1 }, { amount: 0.2 }]), 0.3));

test('record counts only matches with a score, including 0-0', () =>
  assert.deepEqual(record(data.matches), { played: 3, won: 1, drawn: 1, lost: 1, scored: 4, conceded: 3 }));

test('match order', () => {
  assert.deepEqual(upcoming(data.matches).map(m => m.time), ['09:00', '19:00']);
  assert.deepEqual(results(data.matches).map(m => m.date), ['2026-03-15', '2026-03-08', '2026-03-01']);
});

test('squad totals', () => {
  const [al, bo, cy] = squad(data);
  assert.deepEqual([al.goals, al.paid, al.owes], [3, 100, 0]);
  assert.deepEqual([bo.goals, bo.assists, bo.owes], [1, 2, 0]);
  assert.deepEqual([cy.paid, cy.owes], [0, 100]);
  assert.equal(squad({ ...data, team: {} })[2].owes, null);
  const kit = squad({ ...data, payments: [{ player: 'c', amount: 1000, for: 'White kit' }, { player: 'c', amount: 30 }] })[2];
  assert.deepEqual([kit.paid, kit.owes], [30, 70]);
});

test('match checks', () => {
  assert.equal(matchProblem({}), undefined);
  assert.equal(matchProblem({ us: 0, them: 0 }), undefined);
  assert.equal(matchProblem({ us: 2, them: 0, stats: { a: { g: 1 } } }), undefined);
  assert.match(matchProblem({ us: 2 }), /both scores/);
  assert.match(matchProblem({ stats: { a: { g: 1 } } }), /score before/);
  assert.match(matchProblem({ us: 1, them: 0, stats: { a: { g: 2 } } }), /2 goals/);
});

test('players with history are in use', () => {
  assert.equal(playerInUse(data, 'a'), true);
  assert.equal(playerInUse(data, 'c'), false);
});

test('kit numbers are never reused, even from past players', () => {
  const players = [{ id: 'a', name: 'Al', number: 11 }, { id: 'b', name: 'Bo', number: 0, past: 'yes' }, { id: 'c', name: 'Cy', number: 15, past: 'yes' }, { id: 'd', name: 'Di', number: 15, past: 'yes' }];
  assert.match(numberProblem(players, { number: 11 }, 'new'), /belongs to Al/);
  assert.match(numberProblem(players, { number: 0 }, 'new'), /Bo, a past player/);
  assert.equal(numberProblem(players, { number: 12 }, 'new'), undefined);
  assert.equal(numberProblem(players, {}, 'new'), undefined);
  assert.equal(numberProblem(players, { number: 11 }, 'a'), undefined);
  assert.deepEqual(openNumbers(players, 13), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14]);
  assert.equal(numberProblem(players, { number: 15 }, 'd'), undefined); // an old clash can still be edited
});

test('the visitor copy hides past players’ names, notes and the PIN, and opens only with the PIN', async () => {
  const full = { ...data, team: { fee: 100, pin: '2468' }, players: [{ id: 'a', name: 'Al Secret', number: 11 }, { id: 'b', name: 'Bo Secret', preferred: 'Bobo', number: 6, past: 'yes' }, { id: 'c', name: 'Cy Long', preferred: 'Cy' }], payments: [{ player: 'a', amount: 5, note: 'private' }] };
  const copy = forVisitors(full);
  assert.doesNotMatch(JSON.stringify(copy), /Bo Secret|Bobo|private|2468/);
  assert.deepEqual(copy.players.map(who), ['Al Secret', 'No. 6', 'Cy']);
  assert.deepEqual(squad(copy).map(who), ['Al Secret', 'Cy', 'No. 6']);
  assert.equal(full.players[0].name, 'Al Secret');
  const file = await lock(copy, '2468');
  assert.deepEqual(await unlock(file, '2468'), JSON.parse(JSON.stringify(copy)));
  await assert.rejects(unlock(file, '2469'));
});

test('league table: points, then head-to-head before goal difference, as the league ranks it', () => {
  const g = (home, us, them, away) => ({ home, us, them, away });
  const table = (matches, others) => standings({ team: { teams: 'Ants\nBees\n\nCats' }, matches, others }).map(r => [r.place, r.name, r.played, r.diff, r.points]);
  // Riverside lost to Ants but has the better goal difference: level on points, Ants rank higher.
  assert.deepEqual(
    table([{ opponent: 'Ants', us: 0, them: 1 }, { opponent: 'Bees', us: 5, them: 0 }, { opponent: 'Friendly FC', us: 9, them: 0 }, { opponent: 'Cats' }], [g('Ants', 0, 2, 'Bees'), g('Cats', 1, 1, 'Bees')]),
    [[1, 'Bees', 3, -3, 4], [2, 'Ants', 2, -1, 3], [3, 'Riverside United', 2, 4, 3], [4, 'Cats', 1, 0, 1]]);
  // Nobody has played: everyone shares first place.
  assert.deepEqual(table([], []).map(r => r[0]), [1, 1, 1, 1]);
  // Level on everything between themselves: overall goal difference decides.
  assert.deepEqual(table([{ opponent: 'Ants', us: 1, them: 1 }, { opponent: 'Cats', us: 1, them: 0 }], [g('Ants', 3, 0, 'Cats')]).slice(0, 2).map(r => r[1]), ['Ants', 'Riverside United']);
});

test('file versions are up to date (if not, run: node stamp.mjs)', () => assert.deepEqual(outdated.map(([f]) => f), []));

test('what a result would do to our place', () => {
  const next = { opponent: 'C', date: '2027-01-17' };
  const data = { team: { teams: 'A\nB\nC' }, matches: [next], others: [{ home: 'A', us: 1, them: 0, away: 'B' }] };
  // A has 3 points and +1. Beating C by 2 or more puts us top alone; by 1 we're level with A on everything.
  assert.deepEqual(stakes(data, next), ['Win by 2 or more: 1st', 'Win by 1: joint 1st', 'Draw: joint 2nd', 'Lose by 1: joint 3rd', 'Lose by 2 or more: 4th']);
  // Before anyone has played: any win puts us top, and any loss leaves us below the teams still on zero.
  assert.deepEqual(stakes({ ...data, others: [] }, next), ['Win: 1st', 'Draw: joint 1st', 'Lose: 4th']);
});
