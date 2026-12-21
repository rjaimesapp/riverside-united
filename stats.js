// All totals are added in cents so part payments never drift by a fraction.
const cents = n => Math.round((n || 0) * 100);

export const total = list => list.reduce((t, x) => t + cents(x.amount), 0) / 100;

// Players arrive 40 minutes before kick-off. Times are "HH:MM".
export const arrival = time => {
  const [h, m] = time.split(':').map(Number), t = h * 60 + m - 40;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

export const isPlayed = m => Number.isInteger(m.us) && Number.isInteger(m.them);

const byDate = (a, b) => `${a.date} ${a.time ?? ''}`.localeCompare(`${b.date} ${b.time ?? ''}`);

export const upcoming = matches => matches.filter(m => !isPlayed(m)).sort(byDate);
export const results = matches => matches.filter(isPlayed).sort(byDate).reverse();
export const newestFirst = list => [...list].sort(byDate).reverse();

export function record(matches) {
  const r = { played: 0, won: 0, drawn: 0, lost: 0, scored: 0, conceded: 0 };
  for (const m of matches.filter(isPlayed)) {
    r.played++;
    r.scored += m.us;
    r.conceded += m.them;
    r[m.us > m.them ? 'won' : m.us < m.them ? 'lost' : 'drawn']++;
  }
  return r;
}

// Visitors get past players without names, so those go by kit number.
export const who = p => p.preferred ?? p.name ?? (p.number == null ? 'No number yet' : `No. ${p.number}`);

// owes is null until a season fee is set, so nobody shows as paid up by accident.
export function squad({ team, players, matches, payments }) {
  return players.map(p => {
    const lines = matches.map(m => m.stats?.[p.id]).filter(Boolean);
    const paid = total(payments.filter(x => x.player === p.id && !x.for)); // x.for marks a kit payment, not the season fee
    return {
      ...p,
      goals: lines.reduce((t, s) => t + (s.g || 0), 0),
      assists: lines.reduce((t, s) => t + (s.a || 0), 0),
      paid,
      owes: team.fee == null ? null : Math.max(0, cents(team.fee) - cents(paid)) / 100,
    };
  }).sort((a, b) => who(a).localeCompare(who(b), 'en', { numeric: true }));
}

// Returns what is wrong with a match, or undefined if it can be saved.
export function matchProblem(m) {
  const lines = Object.values(m.stats ?? {});
  const goals = lines.reduce((t, s) => t + (s.g || 0), 0);
  const assists = lines.reduce((t, s) => t + (s.a || 0), 0);
  if ((m.us == null) !== (m.them == null)) return 'Enter both scores, or leave both empty.';
  if (m.us == null && lines.length) return 'Enter the score before adding goals or assists.';
  if (goals > m.us) return `You listed ${goals} goals but Riverside scored ${m.us}.`;
  if (assists > m.us) return `You listed ${assists} assists but Riverside scored ${m.us}.`;
}

export const playerInUse = (data, id) =>
  data.payments.some(p => p.player === id) || data.matches.some(m => m.stats?.[id]);

// A kit number belongs to one player for good, so past players' numbers stay taken.
export function numberProblem(players, item, id) {
  if (item.number == null || item.number === players.find(p => p.id === id)?.number) return;
  const owner = players.find(p => p.id !== id && p.number === item.number);
  if (owner) return `Number ${item.number} belongs to ${owner.name}${owner.past ? ', a past player' : ''}. Pick another number.`;
}

// The lowest numbers from 1 to 99 that nobody has ever had.
export const openNumbers = (players, howMany) =>
  Array.from({ length: 99 }, (_, i) => i + 1).filter(n => !players.some(p => p.number === n)).slice(0, howMany);

// What the public file may hold: no PIN, no payment notes and no past players' names.
export const forVisitors = data => ({
  ...data,
  team: { ...data.team, pin: undefined },
  players: data.players.map(({ name, preferred, ...rest }) => rest.past ? rest : { ...rest, name, preferred }),
  payments: data.payments.map(({ note, ...rest }) => rest),
});

export const US = 'Riverside United';
export const leagueTeams = team => [...new Set([US, ...(team.teams ?? '').split('\n').map(x => x.trim()).filter(Boolean)])];

// Ranked in the league's order: points, then points, goal difference and goals in matches between the tied teams, then overall goal difference and goals.
// shortcut: cards, drawing lots and the 1-point late forfeit deduction are not tracked, so teams only those could separate share a place. Add them if a season comes down to it.
export function standings({ team, matches, others }) {
  const names = leagueTeams(team);
  const games = [...matches.map(m => ({ ...m, home: US, away: m.opponent })), ...others]
    .filter(g => isPlayed(g) && names.includes(g.home) && names.includes(g.away));
  const sums = (name, among) => {
    const t = { played: 0, points: 0, diff: 0, goals: 0 };
    for (const g of games) {
      if (![g.home, g.away].includes(name) || !among.includes(g.home) || !among.includes(g.away)) continue;
      const [scored, conceded] = g.home === name ? [g.us, g.them] : [g.them, g.us];
      t.played++;
      t.goals += scored;
      t.diff += scored - conceded;
      t.points += scored > conceded ? 3 : scored === conceded ? 1 : 0;
    }
    return t;
  };
  const rows = names.map(name => ({ name, ...sums(name, names) }));
  for (const r of rows) r.tied = sums(r.name, rows.filter(x => x.points === r.points).map(x => x.name));
  const order = (a, b) => b.points - a.points
    || b.tied.points - a.tied.points || b.tied.diff - a.tied.diff || b.tied.goals - a.tied.goals
    || b.diff - a.diff || b.goals - a.goals;
  rows.sort(order);
  return rows.map(r => ({ ...r, place: rows.findIndex(x => order(x, r) === 0) + 1 }));
}

const ordinal = n => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

// Where one result of our next match would put us, before the other results that day.
// Lines like "Win by 2 or more: 1st", merging margins that end in the same place.
export function stakes(data, match) {
  const after = (us, them) => {
    const table = standings({ ...data, matches: data.matches.map(m => m === match ? { ...m, us, them } : m) });
    const me = table.find(r => r.name === US);
    return `${table.filter(r => r.place === me.place).length > 1 ? 'joint ' : ''}${ordinal(me.place)}`;
  };
  const MAX = 5;
  const lines = [];
  const group = (word, margins, result) => {
    for (let i = 0; i < margins.length;) {
      let j = i;
      while (j + 1 < margins.length && result(margins[j + 1]) === result(margins[i])) j++;
      const lo = Math.min(margins[i], margins[j]), hi = Math.max(margins[i], margins[j]);
      const label = hi === MAX ? (lo === 1 ? word : `${word} by ${lo} or more`) : lo === hi ? `${word} by ${lo}` : `${word} by ${lo} to ${hi}`;
      lines.push(`${label}: ${result(margins[i])}`);
      i = j + 1;
    }
  };
  group('Win', [5, 4, 3, 2, 1], k => after(k, 0));
  lines.push(`Draw: ${after(0, 0)}`);
  group('Lose', [1, 2, 3, 4, 5], k => after(0, k));
  return lines;
}
