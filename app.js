import { total, arrival, isPlayed, upcoming, results, newestFirst, record, squad, who, matchProblem, numberProblem, openNumbers, playerInUse, forVisitors, US, leagueTeams, standings, stakes } from './stats.js?v=35f6da79';
import { lock, unlock, toBase64, fromBase64 } from './lock.js?v=35f6da79';
import { startSigning } from './sign.js?v=35f6da79';

const OWNER = 'rjaimesapp';
const API = `https://api.github.com/repos/${OWNER}/`;
const PRIVATE = 'riverside-united-data/contents/data.json'; // everything, names included
const PUBLIC = 'riverside-united/contents/visitor-data.json'; // no names, encrypted with the PIN
const LIVE = `https://raw.githubusercontent.com/${OWNER}/riverside-united/main/visitor-data.json`;
const NEW_KEY = `https://github.com/settings/personal-access-tokens/new?name=Riverside+United+site&target_name=${OWNER}&expires_in=365&contents=write`;

const PAGES = { index: 'Home', players: 'Players', matches: 'Matches', payments: 'Payments', rules: 'Rules', team: 'Team' };
// Each role's focus, and the team field that holds its list of jobs.
const ROLES = { Captain: ['Team management', 'captainJobs'], Coach: ['Football and strategy', 'coachJobs'] };
const page = document.body.dataset.page;
const main = document.querySelector('main');
const dialog = document.querySelector('dialog');

let data, sha, notice, locked;

// ---------- HTML: every ${value} is escaped unless it came from html`` itself; false and null print nothing ----------

class Safe extends String {}
const escape = v => v instanceof Safe ? v : v === false ? '' : String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const html = (parts, ...values) =>
  new Safe(String.raw({ raw: parts }, ...values.map(v => [v].flat().map(escape).join(''))));

// ---------- Reading and saving ----------

const key = () => localStorage.getItem('riverside-key');

const PROBLEMS = {
  401: 'That access key is wrong or has expired. Sign in with a new one.',
  403: 'GitHub refused. The key needs “Contents: read and write” for both Riverside repositories.',
  404: 'GitHub can’t find the team’s data with this key. Check the key covers both Riverside repositories.',
  409: 'The data was changed somewhere else while this form was open. Close the form, open it again and redo your change.',
};

async function github(method, file, body) {
  let res;
  try {
    res = await fetch(API + file, {
      method,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${key()}`, Accept: 'application/vnd.github+json' },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Couldn’t reach GitHub. Check your connection and try again.');
  }
  if (res.status === 401) localStorage.removeItem('riverside-key');
  if (!res.ok) throw new Error(PROBLEMS[res.status] ?? `GitHub returned error ${res.status}. Try again in a minute.`);
  return res.json();
}

const encode = value => toBase64(new TextEncoder().encode(JSON.stringify(value, null, 1) + '\n'));

async function loadForEditing() {
  const file = await github('GET', PRIVATE);
  data = JSON.parse(new TextDecoder().decode(fromBase64(file.content)));
  sha = file.sha;
}

async function loadForViewing() {
  for (const url of [LIVE, 'visitor-data.json']) {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) continue;
      locked = await res.json();
      const pin = localStorage.getItem('riverside-pin');
      return void (pin && await openWith(pin));
    } catch { /* try the next copy */ }
  }
  throw new Error('Couldn’t load the team’s data. Check your connection and reload the page.');
}

async function openWith(pin) {
  try {
    data = await unlock(locked, pin);
    localStorage.setItem('riverside-pin', pin);
    notice = undefined;
  } catch {
    localStorage.removeItem('riverside-pin');
    notice = 'That PIN isn’t right. Ask the captain for the current one.';
  }
}

// sha makes GitHub refuse the save if the file changed since the form was opened.
async function save(message, change) {
  const next = structuredClone(data);
  change(next);
  const res = await github('PUT', PRIVATE, { message, sha, content: encode(next) });
  data = next;
  sha = res.content.sha;
  try {
    const old = await github('GET', PUBLIC);
    await github('PUT', PUBLIC, { message: 'Update visitor data', sha: old.sha, content: encode(await lock(forVisitors(data), data.team.pin)) });
  } catch (e) {
    throw new Error(`Your change is saved, but visitors still see the old version. Press the button again to retry. (${e.message})`);
  }
}

// ---------- Formatting ----------

const money = n => `${n < 0 ? '−' : ''}${data.team.currency ?? '$'}${Math.abs(n).toLocaleString('en', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const day = (d, year) => new Date(`${d}T12:00`).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short', year: year ? 'numeric' : undefined });
const today = () => new Date().toLocaleDateString('sv'); // Swedish dates are written YYYY-MM-DD
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const playerName = id => who(data.players.find(p => p.id === id));

const shirt = number => html`<svg class="shirt" viewBox="0 0 48 44" aria-hidden="true"><path class="sleeve" d="M14 4 3 12l4 10 6-3zM34 4l11 8-4 10-6-3z"/><path class="front" d="M14 4l5-2q5 6 10 0l5 2 2 12v26H12V16z"/><text x="24" y="29">${number}</text></svg>`;

// Photos are named by player id (not name, the files are public) inside a folder named after the season. If there is no photo, the shirt shows instead.
const picture = p => html`${data.team.season && html`<img class="photo" src="player-photos/${encodeURIComponent(data.team.season)}/${p.id}.jpg" alt="" loading="lazy">`}${shirt(p.number)}`;

// Tapping a picture opens the real edit form for the captain, and a form that writes a message to the captain for everyone else.
const face = p => html`<button class="face"${key() ? html` data-form="players" data-id="${p.id}"` : html` data-face="${p.id}"`} aria-label="Change name or position for ${who(p)}">${picture(p)}</button>`;
const faceHint = () => html`<p class="hint">${key() ? 'Tap a picture to edit that player.' : 'Tap your picture to change your name or position.'}</p>`;

const about = p => [p.role, p.preferred && p.name, p.name && p.number != null && `No. ${p.number}`, p.position].filter(Boolean).join(', ');

// A signature is stored as the season it was for, so everyone has to sign again when the season changes.
const hasSigned = p => p.signed === data.team.season;

const kits = html`<img class="kit" src="images/kit.jpg" alt="The team’s two kits: white fading to black, and green with black sleeves">`;

const button = (label, form, extra = {}) => key()
  ? html`<button data-form="${form}" data-id="${extra.id}" data-player="${extra.player}" class="${extra.id ? 'quiet' : ''}"${extra.about ? html` aria-label="${label} ${extra.about}"` : ''}>${label}</button>`
  : '';

const band = (title, text, action) => html`<div class="band"><div class="wrap"><h1>${title}</h1><p>${text}</p>${action}</div></div>`;

const tally = (m, stat) => Object.entries(m.stats ?? {})
  .filter(([, s]) => s[stat])
  .map(([id, s]) => playerName(id) + (s[stat] > 1 ? ` (${s[stat]})` : ''))
  .join(', ');

const scout = team => data.lastSeason?.find(t => t.team === team)?.scout;

const details = m => [day(m.date), m.time && !isPlayed(m) && `arrive ${arrival(m.time)}`, m.time && `kick-off ${m.time}`, m.location, m.kit && `${m.kit} kit`].filter(Boolean).join(', ');

const matchRow = m => html`<li>
  <div><strong>${m.opponent}</strong><p>${details(m)}</p>${m.note && html`<p>${m.note}</p>`}
  ${key() && isPlayed(m) && !leagueTeams(data.team).includes(m.opponent) && html`<p class="owes">Not counted in the league table, because the opponent isn’t on the team list.</p>`}
  ${tally(m, 'g') && html`<p>Goals: ${tally(m, 'g')}</p>`}${tally(m, 'a') && html`<p>Assists: ${tally(m, 'a')}</p>`}</div>
  ${isPlayed(m)
    ? html`<p class="score"><b>${m.us}–${m.them}</b> ${m.us > m.them ? 'Won' : m.us < m.them ? 'Lost' : 'Drew'}</p>`
    : m.date < today() ? html`<p class="owes">Score needed</p>` : ''}
  ${button('Edit', 'matches', { id: m.id, about: `match against ${m.opponent}` })}</li>`;

// ---------- Pages ----------

const VIEWS = {
  index() {
    const next = upcoming(data.matches).find(m => m.date >= today());
    const [last] = results(data.matches);
    const r = record(data.matches);
    const everyone = squad(data), players = everyone.filter(p => !p.past);
    const owing = players.filter(p => p.owes && !p.hold);
    const scorers = everyone.filter(p => p.goals).sort((a, b) => b.goals - a.goals).slice(0, 5);
    return html`
      <div class="band home"><div class="wrap">
        <div>${next
          ? html`<h1>Next up: ${next.opponent}</h1><p>${details(next)}</p>${next.note && html`<p>${next.note}</p>`}
            ${scout(next.opponent) && html`<p class="scout"><strong>Scouting report:</strong> ${scout(next.opponent)}</p>`}
            ${leagueTeams(data.team).includes(next.opponent) && html`<div class="stakes"><strong>Where a result would put us in the table</strong> (before the other results that day)
              <ul>${stakes(data, next).map(line => html`<li>${line}</li>`)}</ul></div>`}`
          : html`<h1>No match scheduled</h1><p>The next match will show here once it’s added.</p>`}
        ${last && html`<p class="last">Last result: Riverside ${last.us}–${last.them} ${last.opponent}</p>`}</div>
        <img src="images/crest.png" alt="">
      </div></div>
      <div class="wrap">
        <div class="columns">
          <section><h2>Season so far</h2>
            ${r.played ? html`<table><thead><tr><th>Played</th><th>Won</th><th>Drawn</th><th>Lost</th><th>Goals</th></tr></thead>
              <tbody><tr class="big"><td>${r.played}</td><td>${r.won}</td><td>${r.drawn}</td><td>${r.lost}</td><td>${r.scored}–${r.conceded}</td></tr></tbody></table>`
              : html`<p>No results yet.</p>`}
            ${scorers.length ? html`<h3>Top scorers</h3><ol class="scorers">${scorers.map(p => html`<li>${who(p)} <b>${p.goals}</b></li>`)}</ol>` : ''}
          </section>
          <section><h2>Season fees</h2>
            ${data.team.fee == null ? html`<p>The season fee hasn’t been set yet.</p>`
              : html`<p>${owing.length ? `${count(owing.length, 'player')} ${owing.length === 1 ? 'hasn’t' : 'haven’t'} paid yet.` : 'Everyone has paid.'}</p>
                <p><a href="payments.html">See who hasn’t paid</a></p>`}
          </section>
        </div>
        <section><h2>The squad</h2>${faceHint()}<ul class="squad">${players.map(p => html`<li>${face(p)}<strong>${who(p)}</strong><p>${about(p)}</p></li>`)}</ul></section>
      </div>`;
  },

  players() {
    const players = squad(data).filter(p => !p.past);
    const past = squad(data).filter(p => p.past).sort((a, b) => (a.number ?? 100) - (b.number ?? 100));
    return html`${band('Players', `${count(players.length, 'player')} in the squad`, button('Add player', 'players'))}
      <div class="wrap">${faceHint()}<table><thead><tr><th>Player</th><th class="num">Goals</th><th class="num">Assists</th>${key() && html`<th></th>`}</tr></thead>
      <tbody>${players.map(p => html`<tr><td><div class="player">${face(p)}<div><strong>${who(p)}</strong><p>${about(p)}</p>
          ${hasSigned(p) ? html`<span class="paid">Form signed</span>` : html`<span class="owes">Form not signed</span> ${key() && html`<button data-signed="${p.id}" aria-label="Mark form signed for ${who(p)}">Mark signed</button>`}`}</div></div></td>
        <td class="num">${p.goals}</td><td class="num">${p.assists}</td>${key() && html`<td class="num">${button('Edit', 'players', { id: p.id, about: p.name })}</td>`}</tr>`)}</tbody></table>
      <section><h2>Open kit numbers</h2><p>Nobody has had these, so a new player can pick one.</p><p class="taken">${openNumbers(data.players, 10).join(', ')}</p></section>
      ${past.length ? html`<section><h2>Past players</h2><p>Kit numbers are never reused, so these stay taken.</p>
        ${!key() ? html`<p class="taken">${[...new Set(past.map(p => p.number))].filter(n => n != null).join(', ')}</p>` : html`<ul class="past">${past.map(p => html`<li><b>${p.number ?? '–'}</b><span>${p.name}</span>${button('Edit', 'players', { id: p.id, about: p.name })}</li>`)}</ul>`}</section>` : ''}</div>`;
  },

  matches() {
    const r = record(data.matches), next = upcoming(data.matches), past = results(data.matches);
    const table = standings(data), started = table.some(t => t.played);
    return html`${band('Matches', r.played ? `Played ${r.played}: won ${r.won}, drew ${r.drawn}, lost ${r.lost}` : 'No results yet', html`${button('Add match', 'matches')} ${button('Add other teams’ match', 'others')}`)}
      <div class="wrap">
        <section><h2>League table</h2>
          <table class="league"><thead><tr><th>Place</th><th>Team</th><th class="num">Played</th><th class="num">Goal diff.</th><th class="num">Points</th></tr></thead>
          <tbody>${table.map(t => html`<tr class="${t.name === US ? 'us' : ''}"><td>${started ? t.place : '–'}</td><td>${t.name}</td><td class="num">${t.played}</td><td class="num">${t.diff}</td><td class="num"><b>${t.points}</b></td></tr>`)}</tbody></table>
          <p class="lead">Calculated from the results on this page. A win is 3 points and a draw is 1.${table.length < 6 && ' The teams in our division aren’t confirmed yet.'}</p></section>
        <section><h2>Coming up</h2>${next.length ? html`<ul class="rows">${next.map(matchRow)}</ul>` : html`<p>Nothing scheduled.</p>`}</section>
        <section><h2>Results</h2>${past.length ? html`<ul class="rows">${past.map(matchRow)}</ul>` : html`<p>Scores, scorers and assists show here after the first match.</p>`}</section>
        ${data.others.length ? html`<section><h2>Other teams’ matches</h2><ul class="rows">${newestFirst(data.others).reverse().map(g => html`<li>
          <div><strong>${g.home} ${isPlayed(g) ? `${g.us}–${g.them}` : 'v'} ${g.away}</strong><p>${[day(g.date), g.time].filter(Boolean).join(', ')}</p></div>
          ${button('Edit', 'others', { id: g.id, about: `${g.home} against ${g.away}` })}</li>`)}</ul></section>` : ''}
        ${data.lastSeason && html`<section><h2>Last season (2026)</h2>
          <p>Laduma played in division 3 and Don’t Care in division 1, so their numbers don’t compare directly with the rest.</p>
          <ul class="rows">${data.lastSeason.map(t => html`<li><div><strong>${t.team}</strong><p>${t.season}</p><p>Last 5 games: ${t.form}</p>${t.vsUs && html`<p>Against us: ${t.vsUs}</p>`}</div></li>`)}</ul></section>`}
      </div>`;
  },

  payments() {
    const unpaid = squad(data).filter(p => !p.past && p.owes).sort((a, b) => !!a.hold - !!b.hold), got = total(data.payments), spent = total(data.expenses);
    return html`${band('Payments', data.team.fee == null ? 'The season fee hasn’t been set yet' : `Season fee: ${money(data.team.fee)} per player`,
        html`${button('Record payment', 'payments')} ${button('Add expense', 'expenses')} ${button('Set season fee', 'team')}`)}
      <div class="wrap">
        ${data.team.howToPay && html`<section><h2>How to pay</h2><p class="pay">${data.team.howToPay}</p></section>`}
        <section><h2>Not paid yet</h2>
          ${unpaid.length ? html`<ul class="rows">${unpaid.map(p => html`<li>
            <div><strong>${who(p)}</strong>${p.paid ? html`<p>${money(p.paid)} paid so far</p>` : ''}</div>${p.hold ? html`<span>On hold</span>` : html`<span class="owes">${money(p.owes)}</span>`}
            ${button('Add payment', 'payments', { player: p.id, about: `from ${p.name}` })}</li>`)}</ul>` : html`<p>${data.team.fee == null ? 'The season fee hasn’t been set yet.' : 'Everyone has paid.'}</p>`}
          ${data.team.newKits && html`<p class="lead"><strong>New kits:</strong> ${data.team.newKits}</p>${kits}`}</section>
        <section><h2>Payments made</h2>${data.payments.length ? html`<ul class="rows">${newestFirst(data.payments).map(x => html`<li>
            <div><strong>${playerName(x.player)}</strong><p>${[day(x.date, true), x.for, x.note].filter(Boolean).join(', ')}</p></div><b>${money(x.amount)}</b>
            ${button('Edit', 'payments', { id: x.id, about: `payment from ${playerName(x.player)}` })}</li>`)}</ul>` : html`<p>None yet.</p>`}</section>
        <section><h2>Paid by the captain</h2><ul class="rows">
          ${newestFirst(data.expenses).map(x => html`<li><div><strong>${x.what}</strong>${key() && html`<p>${day(x.date, true)}</p>`}</div><b>${money(x.amount)}</b>
            ${button('Edit', 'expenses', { id: x.id, about: x.what })}</li>`)}
          ${data.team.bond && html`<li><div><strong>Deposit</strong><p>Refundable${key() && ', so not counted in the team fund'}</p></div><b>${money(data.team.bond)}</b></li>`}</ul></section>
        ${key() && html`<section><h2>Team fund</h2><p>This shows only when you’re signed in.</p>
          <dl class="fund"><div><dt>Collected</dt><dd>${money(got)}</dd></div><div><dt>Spent</dt><dd>${money(spent)}</dd></div><div><dt>Left</dt><dd>${money(total([{ amount: got }, { amount: -spent }]))}</dd></div></dl></section>`}
      </div>`;
  },

  // The rules text lives in rules.html.
  rules() {
    const names = squad(data).filter(p => !p.past && !hasSigned(p)).map(who);
    const signing = names.length ? html`<p class="lead"><strong>Still to sign (${names.length}):</strong> ${names.join(', ')}</p>` : html`<p class="lead paid">Everyone has signed.</p>`;
    const text = document.querySelector('#rules').innerHTML.replace('<!-- still to sign -->', () => signing);
    return html`${band('League rules', '2027 Greater Taipei Adult Football League')}<div class="wrap">${new Safe(text)}</div>`;
  },

  // Text taken from the league's PDF. Each entry is a level (h for a heading, 0 to 3 for indent) and its pieces; em marks the PDF's colored words.
  'rules-zh': () => html`${band('競賽規程', '116年大臺北社會人足球聯賽')}<div class="wrap"><p class="lead"><a href="rules.html">English version</a></p>
    <p class="must" lang="zh-Hant"><a href="rules.html">球員參賽同意書</a>：所有球員都必須簽名</p>
    <div class="zh" lang="zh-Hant">${data.rulesZh.map(([level, ...pieces]) => {
      const text = pieces.map(x => x.em ? html`<em>${x.em}</em>` : x);
      return level === 'h' ? html`<h2>${text}</h2>` : html`<p class="in${level}">${text}</p>`;
    })}</div></div>`,

  team() {
    const t = data.team;
    const link = /^https?:\/\//.test(t.leagueUrl) && html`<a href="${t.leagueUrl}">${t.league || t.leagueUrl}</a>`;
    const rows = [['Season', t.season], ['Home field', t.field], ['League', link || t.league], ['Contact', t.contact], ['How to pay', t.howToPay], ['Kit', t.kit], ['New kits', t.newKits], ['Notes', t.notes]];
    return html`${band('Team info', 'Where we play, what we wear and how to reach us', button('Edit team info', 'team'))}
      <div class="wrap"><dl class="info">${rows.filter(([, v]) => v || key()).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v || 'Not added yet'}</dd></div>`)}</dl>
      <section><h2>Where we play</h2><p>Chenguang Soccer Field (晨光足球場). <a href="https://maps.app.goo.gl/uWZE4oY6FXR7dh3i7" target="_blank" rel="noopener">Open in Google Maps</a></p>
        <iframe class="map" title="Map of Chenguang Soccer Field" loading="lazy" allowfullscreen src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3600!2d121.4910372!3d25.0208822!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3442a83534345729%3A0x68cf9d655c6ff082!2sChenguang%20Soccer%20Field!5e0!3m2!1sen!2stw"></iframe></section>
      <div class="columns">${Object.entries(ROLES).map(([role, [focus, field]]) => {
        const p = data.players.find(x => x.role === role && !x.past);
        return t[field] && html`<section><h2>${role}</h2>${p && html`<div class="player">${picture(p)}<div><strong>${who(p)}</strong><p>${focus}</p></div></div>`}
          <ul class="jobs">${t[field].split('\n').filter(Boolean).map(job => html`<li>${job}</li>`)}</ul></section>`;
      })}</div>
      ${kits}</div>`;
  },
};

// Works like a phone lock: the dots fill up and the last digit opens the site. The file says how many digits to expect.
let typed = '';
const pinScreen = () => html`<div class="pin ${notice ? 'wrong' : ''}"><img src="images/crest.png" alt=""><h1>Enter the team PIN</h1>
  <p class="dots" role="img" aria-label="No digits entered">${Array.from({ length: locked.digits }, () => html`<span></span>`)}</p>
  <p class="error" role="alert">${notice}</p>
  <div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => html`<button data-pin="${n}">${n}</button>`)}<button data-pin="erase" aria-label="Delete the last digit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7zM12 9.5l5 5M17 9.5l-5 5"/></svg></button></div></div>`;

async function pressKey(k) {
  if (typed.length === locked.digits) return; // the last try is still being checked
  typed = k === 'erase' ? typed.slice(0, -1) : typed + k;
  const dots = main.querySelector('.dots');
  dots.setAttribute('aria-label', `${count(typed.length, 'digit')} entered`);
  [...dots.children].forEach((dot, n) => dot.classList.toggle('on', n < typed.length));
  if (typed.length < locked.digits) return;
  await openWith(typed);
  typed = '';
  render();
}

function render() {
  document.querySelector('header').innerHTML = html`<div class="wrap"><a class="brand" href="index.html"><img src="images/crest.png" alt="">Riverside United</a>
    <nav aria-label="Main">${Object.entries(PAGES).map(([p, label]) => html`<a href="${p}.html"${page.startsWith(p) ? html` aria-current="page"` : ''}>${label}</a>`)}</nav></div>`;
  document.querySelector('footer').innerHTML = key()
    ? html`<div class="wrap"><p>Signed in as captain, so you also see past players’ names. Visitors don’t. Your changes reach them within about 5 minutes.</p><button class="quiet" data-sign-out>Sign out</button></div>`
    : '';
  main.innerHTML = !data && locked ? pinScreen() : html`${notice && html`<p class="notice" role="alert">${notice}</p>`}${data && VIEWS[page]()}`;
  const signForm = main.querySelector('#sign');
  if (signForm) startSigning(signForm, squad(data).filter(p => !p.past));
  if (data) kitReminder();
}

// Pops up once a day on each device until the end of the kit order deadline day.
function kitReminder() {
  const end = data.team.kitDeadline && new Date(`${data.team.kitDeadline}T23:59:59`);
  if (!end || end < new Date() || dialog.open) return;
  try {
    if (localStorage.getItem('kit-reminder') === today()) return;
    localStorage.setItem('kit-reminder', today());
  } catch { /* private browsing: show it anyway */ }
  dialog.innerHTML = html`<div class="reminder"><h2 id="form-title">Order your new kit</h2>
    <p>Order by <strong>${day(data.team.kitDeadline)}</strong>. ${data.team.newKits}</p>
    <p class="countdown" role="timer" aria-live="off"></p>${kits}
    <div class="buttons"><button data-close>OK</button><a class="open quiet" href="payments.html">See how to pay</a></div></div>`;
  const left = dialog.querySelector('.countdown');
  const tick = () => {
    const s = Math.max(0, Math.floor((end - new Date()) / 1000)), two = n => String(n).padStart(2, '0');
    left.textContent = `${count(Math.floor(s / 86400), 'day')} ${two(Math.floor(s / 3600) % 24)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)} left`;
  };
  tick();
  const timer = setInterval(tick, 1000);
  dialog.addEventListener('close', () => clearInterval(timer), { once: true });
  dialog.showModal();
}

// ---------- Forms ----------

const positionField = { name: 'position', label: 'Position (one or two)', type: 'positions' };

const FORMS = {
  players: { one: 'player', problem: (item, id) => numberProblem(data.players, item, id), fields: () => [
    { name: 'name', label: 'Full name', required: true },
    { name: 'preferred', label: 'Preferred name (shown instead of the full name)' },
    { name: 'number', label: 'Shirt number', type: 'number', min: 0, max: 99 },
    positionField,
    { name: 'role', label: 'Role', options: ['', ...Object.keys(ROLES)].map(x => [x, x]) },
    { name: 'past', label: 'Status', options: [['', 'Current player'], ['yes', 'Past player (keeps their number)']] },
    { name: 'signed', label: 'Consent form', options: [['', 'Not signed'], [data.team.season, 'Signed']] },
    { name: 'hold', label: 'Season fee', options: [['', 'Due as normal'], ['yes', 'On hold']] },
  ] },
  matches: { one: 'match', problem: matchProblem, fields: () => [
    { name: 'opponent', label: 'Opponent', required: true, suggest: leagueTeams(data.team).slice(1) },
    { name: 'date', label: 'Date', type: 'date', required: true },
    { name: 'time', label: 'Kick-off', type: 'time' },
    { name: 'location', label: 'Field' },
    { name: 'kit', label: 'Our kit', options: ['', 'Green', 'White'].map(x => [x, x]) },
    { name: 'note', label: 'Note' },
    { name: 'us', label: 'Riverside score', type: 'number', min: 0, max: 99 },
    { name: 'them', label: 'Opponent score', type: 'number', min: 0, max: 99 },
    { name: 'stats', label: 'Goals and assists', type: 'stats' },
  ] },
  others: { one: 'other teams’ match', problem: g => g.home === g.away ? 'Pick two different teams.' : matchProblem(g), fields: () => {
    const options = ['', ...leagueTeams(data.team).slice(1)].map(x => [x, x]);
    return [
      { name: 'home', label: 'First team', required: true, options },
      { name: 'us', label: 'First team’s score', type: 'number', min: 0, max: 99 },
      { name: 'away', label: 'Second team', required: true, options },
      { name: 'them', label: 'Second team’s score', type: 'number', min: 0, max: 99 },
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'time', label: 'Kick-off', type: 'time' },
    ];
  } },
  payments: { one: 'payment', fields: () => [
    { name: 'player', label: 'Player', required: true, options: [['', ''], ...squad(data).sort((a, b) => !!a.past - !!b.past).map(p => [p.id, who(p) + (p.past ? ' (past player)' : '')])] },
    { name: 'for', label: 'For', options: [['', 'Season fee'], ['White kit', 'White kit'], ['Green kit', 'Green kit'], ['Both kits', 'Both kits']] },
    { name: 'amount', label: 'Amount', type: 'number', min: 0.01, step: 0.01, required: true },
    { name: 'date', label: 'Date', type: 'date', required: true },
    { name: 'note', label: 'Note (only you see this)' },
  ] },
  expenses: { one: 'expense', fields: () => [
    { name: 'what', label: 'What it was for', required: true },
    { name: 'amount', label: 'Amount', type: 'number', min: 0.01, step: 0.01, required: true },
    { name: 'date', label: 'Date', type: 'date', required: true },
  ] },
  team: { one: 'team info', problem: t => /^\d{4,8}$/.test(t.pin) ? undefined : 'The visitor PIN must be 4 to 8 digits.', fields: () => [
    { name: 'pin', label: 'Visitor PIN (changing it makes everyone enter the new one)', required: true },
    { name: 'season', label: 'Season (also the name of its photo folder)', required: true },
    { name: 'fee', label: 'Season fee per player', type: 'number', min: 0, step: 0.01 },
    { name: 'currency', label: 'Currency symbol', required: true },
    { name: 'field', label: 'Home field' },
    { name: 'league', label: 'League' },
    { name: 'teams', label: 'Other teams in our division (one per line)', type: 'textarea' },
    { name: 'leagueUrl', label: 'League website', type: 'url' },
    { name: 'contact', label: 'Contact (everyone with the PIN sees this)' },
    { name: 'howToPay', label: 'How to pay (everyone with the PIN sees this)', type: 'textarea' },
    { name: 'captainJobs', label: 'Captain’s jobs (one per line)', type: 'textarea' },
    { name: 'coachJobs', label: 'Coach’s jobs (one per line)', type: 'textarea' },
    { name: 'kit', label: 'Kit', type: 'textarea' },
    { name: 'newKits', label: 'Ordering new kits', type: 'textarea' },
    { name: 'bond', label: 'Refundable bond held by the league', type: 'number', min: 0 },
    { name: 'notes', label: 'Notes', type: 'textarea' },
  ] },
};

function fieldHtml(f, value) {
  if (f.type === 'stats') return html`<fieldset><legend>${f.label}</legend>${squad(data).filter(p => !p.past || value?.[p.id]).map(p => html`<div class="stat"><span>${who(p)}</span>
    ${[['g', 'Goals'], ['a', 'Assists']].map(([s, label]) => html`<label>${label} <input type="number" min="0" max="99" inputmode="numeric" name="${s}:${p.id}" value="${value?.[p.id]?.[s]}" aria-label="${label}, ${who(p)}"></label>`)}</div>`)}</fieldset>`;
  if (f.type === 'positions') return html`<fieldset class="checks"><legend>${f.label}</legend>${['Goalkeeper', 'Defender', 'Midfielder', 'Forward'].map(x =>
    html`<label><input type="checkbox" name="${f.name}" value="${x}"${value?.split(' / ').includes(x) ? html` checked` : ''}>${x}</label>`)}</fieldset>`;
  const required = f.required ? html` required` : '';
  const control = f.options
    ? html`<select name="${f.name}"${required}>${f.options.map(([v, label]) => html`<option value="${v}"${v === (value ?? '') ? html` selected` : ''}>${label}</option>`)}</select>`
    : f.type === 'textarea' ? html`<textarea name="${f.name}" rows="3">${value}</textarea>`
    : html`<input name="${f.name}" type="${f.type ?? 'text'}" value="${value}"${required}${f.suggest ? html` list="${f.name}-list"` : ''}${f.type === 'number' ? html` min="${f.min}" max="${f.max}" step="${f.step ?? 1}"` : ''}>${f.suggest && html`<datalist id="${f.name}-list">${f.suggest.map(x => html`<option value="${x}"></option>`)}</datalist>`}`;
  return html`<label>${f.label}${control}</label>`;
}

function readForm(form, fields) {
  const item = {};
  for (const f of fields) {
    if (f.type === 'stats') {
      for (const { id } of data.players) {
        const g = Number(form.elements[`g:${id}`]?.value), a = Number(form.elements[`a:${id}`]?.value);
        if (g || a) (item.stats ??= {})[id] = { g, a };
      }
    } else {
      const value = f.type === 'positions'
        ? [...form.querySelectorAll(`[name=${f.name}]:checked`)].map(box => box.value).join(' / ')
        : form.elements[f.name].value.trim();
      if (value !== '') item[f.name] = f.type === 'number' ? Number(value) : value;
    }
  }
  return item;
}

// Once two positions are ticked, the others can't be.
function limitPositions() {
  const boxes = [...dialog.querySelectorAll('[name=position]')];
  const full = boxes.filter(b => b.checked).length >= 2;
  for (const b of boxes) b.disabled = full && !b.checked;
}
dialog.addEventListener('change', limitPositions);

function showDialog(title, body, submitLabel, onSubmit, onDelete) {
  dialog.innerHTML = html`<form><h2 id="form-title">${title}</h2>${body}<p class="error" role="alert"></p>
    <div class="actions"><button>${submitLabel}</button><button type="button" class="quiet" data-close>Cancel</button>
    ${onDelete && html`<button type="button" class="quiet delete">Delete</button>`}</div></form>`;
  const form = dialog.querySelector('form');
  const run = async work => {
    const buttons = form.querySelectorAll('button');
    buttons.forEach(b => b.disabled = true);
    form.querySelector('.error').textContent = '';
    try {
      await work();
      notice = undefined;
      dialog.close();
      render();
    } catch (e) {
      form.querySelector('.error').textContent = e.message;
      buttons.forEach(b => b.disabled = false);
    }
  };
  form.addEventListener('submit', e => { e.preventDefault(); run(() => onSubmit(form)); });
  form.querySelector('.delete')?.addEventListener('click', () => confirm(onDelete.warning ?? 'Delete this for good?') && run(onDelete));
  limitPositions();
  dialog.showModal();
}

async function openForm({ form: kind, id, player }) {
  await loadForEditing();
  const { one, fields, problem } = FORMS[kind];
  const old = kind === 'team' ? data.team : data[kind].find(x => x.id === id);
  const itemId = id || crypto.randomUUID(); // an Add button's id is '', not undefined. Fixed now, so pressing Save twice can't add it twice
  if (id && !old) throw new Error(`That ${one} was already deleted.`);
  const start = old ?? { date: kind === 'matches' ? undefined : today(), player, amount: player && squad(data).find(p => p.id === player).owes };
  const shown = fields();

  showDialog(old ? `Edit ${one}` : `Add ${one}`, shown.map(f => fieldHtml(f, start[f.name])), 'Save', async form => {
    const item = readForm(form, shown);
    const wrong = problem?.(item, itemId);
    if (wrong) throw new Error(wrong);
    await save(`${old ? 'Edit' : 'Add'} ${one}`, next => {
      if (kind === 'team') return void (next.team = item);
      const i = next[kind].findIndex(x => x.id === itemId);
      next[kind][i < 0 ? next[kind].length : i] = { id: itemId, ...item };
    });
  }, old && kind !== 'team' && Object.assign(async () => {
    if (kind === 'players' && playerInUse(data, id)) throw new Error(`${old.name} has payments, goals or assists recorded, so deleting them would change the team’s totals. Set their status to Past player instead.`);
    await save(`Delete ${one}`, next => { next[kind] = next[kind].filter(x => x.id !== id); });
  }, kind === 'players' && { warning: `Delete ${old.name} for good? This also frees their kit number. To keep the number taken, cancel and set their status to Past player.` }));
}

// Visitors can't save, so their change goes to the captain as a message.
function openChange(id) {
  const p = data.players.find(x => x.id === id);
  const fields = [{ name: 'shown', label: 'Name shown on the site', required: true }, positionField];
  showDialog(`Change details for ${who(p)}`, html`<p>This writes a message for you to send to the captain, who updates the site.</p>
    ${fieldHtml(fields[0], who(p))}${fieldHtml(fields[1], p.position)}`, 'Send to the captain', async form => {
    const { shown, position } = readForm(form, fields);
    const changes = [shown !== who(p) && `Name: ${shown}.`, position !== p.position && `Position: ${position ?? 'none'}.`].filter(Boolean);
    if (!changes.length) throw new Error('Change your name or position first.');
    const text = `Riverside United site change for No. ${p.number ?? '–'} ${p.name}. ${changes.join(' ')}`;
    if (!navigator.share) return void prompt('Copy this message and send it to the captain:', text);
    try { await navigator.share({ text }); } catch { throw new Error('Not sent yet. Press the button again when you’re ready.'); }
  });
}

function openSignIn() {
  showDialog('Captain sign in', html`<p>Paste your access key. This device stays signed in until you sign out.</p>
    <input class="hidden" name="username" autocomplete="username" value="Riverside United captain" tabindex="-1" aria-hidden="true" readonly>
    <label>Access key<input name="key" type="password" autocomplete="current-password" required></label>
    <details><summary>I don’t have a key</summary><ol>
      <li><a href="${NEW_KEY}" target="_blank" rel="noopener">Create one on GitHub</a>.</li>
      <li>Under Repository access, choose “Only select repositories” and pick both riverside-united and riverside-united-data.</li>
      <li>Under Permissions, check that Contents is set to “Read and write”.</li>
      <li>Generate the key, copy it and paste it here. Let your browser save it as a password.</li></ol></details>`,
  'Sign in', async form => {
    localStorage.setItem('riverside-key', form.elements.key.value.trim());
    try { await loadForEditing(); } catch (e) { localStorage.removeItem('riverside-key'); throw e; }
  });
}

document.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  if ('close' in b.dataset) dialog.close();
  if (b.dataset.face) openChange(b.dataset.face);
  if (b.dataset.pin) pressKey(b.dataset.pin);
  if ('signOut' in b.dataset) { localStorage.removeItem('riverside-key'); location.reload(); }
  if (b.dataset.form || b.dataset.signed) {
    b.disabled = true;
    try {
      if (b.dataset.form) await openForm(b.dataset);
      else {
        await loadForEditing();
        await save('Mark consent form signed', next => { next.players.find(p => p.id === b.dataset.signed).signed = next.team.season; });
        notice = undefined;
        render();
      }
    } catch (err) { notice = err.message; render(); scrollTo(0, 0); }
    b.disabled = false;
  }
});

document.addEventListener('keydown', e => {
  if (data || !locked || dialog.open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^\d$/.test(e.key)) pressKey(e.key);
  if (e.key === 'Backspace') pressKey('erase');
});

// Drop any image whose file is missing; for a player that reveals the shirt.
document.addEventListener('error', e => e.target.matches?.('img') && e.target.remove(), true);

// ---------- Start ----------

render();
try {
  if (key()) await loadForEditing().catch(e => { notice = e.message; });
  if (!data) await loadForViewing();
} catch (e) {
  notice = e.message;
}
render();

// There is no sign-in button. The captain opens the site with #captain at the end of the address.
const checkAddress = () => location.hash === '#captain' && !key() && openSignIn();
addEventListener('hashchange', checkAddress);
checkAddress();
