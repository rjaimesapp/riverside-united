// All totals are added in cents so part payments never drift by a fraction.
const cents = n => Math.round((n || 0) * 100);

export const total = list => list.reduce((t, x) => t + cents(x.amount), 0) / 100;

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

// Visitors get players without names, so they go by kit number.
export const who = p => p.name ?? (p.number == null ? 'No number yet' : `No. ${p.number}`);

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
  }).sort((a, b) => a.name && b.name ? a.name.localeCompare(b.name) : (a.number ?? 100) - (b.number ?? 100));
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

// What the public file may hold: no PIN, no payment notes, and player names only on the payments they made.
export const forVisitors = data => ({
  ...data,
  team: { ...data.team, pin: undefined },
  players: data.players.map(({ name, ...rest }) => rest),
  payments: data.payments.map(({ note, ...rest }) => ({ ...rest, name: data.players.find(p => p.id === rest.player)?.name })),
});
