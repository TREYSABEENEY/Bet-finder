// Bet Finder app. Plain JavaScript, no frameworks. Reads data/latest.json made by the data job.
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x, d = 0) => (x == null ? '–' : (x * 100).toFixed(d) + '%');
const odds = (a) => (a == null ? '–' : a > 0 ? '+' + a : String(a));
const money = (x) => (x < 0 ? '-$' : '$') + Math.abs(x).toFixed(2);

// ---------- Settings (saved on this device) ----------
const S = Object.assign(
  { breakeven: 54.2, bankroll: 500, league: 'ALL', tab: 'games', bench: false },
  JSON.parse(localStorage.getItem('bf.settings') || '{}'),
);
const saveSettings = () => localStorage.setItem('bf.settings', JSON.stringify(S));
let bets = JSON.parse(localStorage.getItem('bf.bets') || '[]');
const saveBets = () => localStorage.setItem('bf.bets', JSON.stringify(bets));

let D = null; // the data
// Safety net: show names like "Jalen Brunson" even if a source sent them in lowercase.
const nameCase = (s = '') => (s === s.toLowerCase() ? s.replace(/(^|[\s\-'])([a-z])/g, (m, p, c) => p + c.toUpperCase()) : s);
let playerQuery = '';

async function load() {
  try {
    const r = await fetch('data/latest.json?t=' + Date.now());
    D = await r.json();
    for (const p of D.props || []) p.player = nameCase(p.player);
  } catch {
    D = null;
  }
  render();
}

const inLeague = (x) => S.league === 'ALL' || x.league === S.league;

// ---------- Your PrizePicks line overrides and slip (saved on this device) ----------
let overrides = JSON.parse(localStorage.getItem('bf.pp') || '{}'); // propId -> line
let slip = JSON.parse(localStorage.getItem('bf.slip') || '[]'); // propIds
const saveOverrides = () => localStorage.setItem('bf.pp', JSON.stringify(overrides));
const saveSlip = () => localStorage.setItem('bf.slip', JSON.stringify(slip));
const pid = (p) => `${p.league}|${p.athleteId}|${p.stat}`;
// Slip entries are "propId#Over" or "propId#Under" (older saves without a side use the app's side).
const slipId = (x) => x.split('#')[0];
const slipSide = (id) => { const x = slip.find((y) => slipId(y) === id); return x ? (x.split('#')[1] || 'auto') : null; };
function toggleSlip(id, side) {
  const cur = slipSide(id);
  slip = slip.filter((y) => slipId(y) !== id);
  if (cur !== side) slip = slip.concat(`${id}#${side}`).slice(-6);
  saveSlip();
}

// Same math as the data job: estimate the fair over-chance at a different line.
function normCdf(x) { const t = 1 / (1 + 0.2316419 * Math.abs(x)); const d = 0.3989423 * Math.exp(-x * x / 2); const q = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - q : q; }
function normInv(p) { let lo = -8, hi = 8; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (normCdf(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; }
function overAt(pOver, bookLine, target, stat) {
  if (pOver == null) return null;
  if (bookLine === target) return pOver;
  const sd = stat.includes('yds') ? 0.28 * bookLine + 5 : Math.max(0.7, 1.25 * Math.sqrt(Math.max(bookLine, 0.5)));
  const mu = bookLine - sd * normInv(1 - pOver);
  return 1 - normCdf((target - mu) / sd);
}
// The line we judge: your typed PrizePicks line, else the pulled PrizePicks line, else DraftKings' line.
function lineOf(p) { const o = overrides[pid(p)]; return o != null ? o : p.pp ? p.pp.line : p.dk.line; }
function lineSource(p) { return overrides[pid(p)] != null ? 'your PrizePicks line' : p.pp ? 'PrizePicks line' : 'DraftKings line (PrizePicks is usually the same)'; }

// ---------- Edge math ----------
function edgeOf(p) {
  if (p.stale) return null; // DraftKings price on ESPN is hours old: don't call it an edge
  const line = lineOf(p);
  const fo = overAt(p.dk?.fairOver, p.dk?.line, line, p.stat);
  if (fo == null) return null;
  const side = fo >= 0.5 ? 'Over' : 'Under';
  const prob = side === 'Over' ? fo : 1 - fo;
  // A lopsided DraftKings line (over 62%) is rarely the line PrizePicks posts. Don't rank it unless the PrizePicks line is known.
  if (prob > 0.62 && !p.pp && overrides[pid(p)] == null) return null;
  return { side, prob, edge: prob - S.breakeven / 100, line };
}
function probFor(p, side) {
  const fo = overAt(p.dk?.fairOver, p.dk?.line, lineOf(p), p.stat);
  if (fo == null) return null;
  return side === 'Under' ? 1 - fo : fo;
}
// Bet size in units (1 unit = 1% of bankroll), capped at 2 units.
function units(edge) {
  if (edge == null || edge <= 0) return 0;
  if (edge < 0.02) return 0.5;
  if (edge < 0.04) return 1;
  if (edge < 0.07) return 1.5;
  return 2;
}

function propTags(p, e) {
  const t = [];
  const line = lineOf(p);
  if (line !== p.dk.line) t.push(`<span class="tag ${Math.abs(line - p.dk.line) >= 1 ? 'good' : 'info'}">Line gap: PrizePicks ${line} vs DraftKings ${p.dk.line}</span>`);
  if (p.stale) t.push(`<span class="tag warn">DraftKings odds here are out of date${p.dk.updated ? ' (last update ' + new Date(p.dk.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ')' : ''}. Not ranked; check the app before betting.</span>`);
  if (p.injury) t.push(`<span class="tag bad">⚠ ${esc(p.injury.status)}${p.injury.note ? ': ' + esc(p.injury.note.slice(0, 60)) : ''}</span>`);
  if (p.teammatesOut?.length) t.push(`<span class="tag warn" title="${esc(p.teammatesOut.join(', '))}">Teammates out: ${esc(p.teammatesOut.slice(0, 3).join(', '))}${p.teammatesOut.length > 3 ? '…' : ''}</span>`);
  if (p.dk.openLine != null && p.dk.openLine !== p.dk.line) {
    const up = p.dk.line > p.dk.openLine;
    t.push(`<span class="tag ${e && (e.side === 'Over') === up ? 'good' : 'warn'}">DK line moved ${p.dk.openLine} → ${p.dk.line} (money on ${up ? 'Over' : 'Under'})</span>`);
  } else if (p.dk.openFairOver != null && Math.abs(p.dk.openFairOver - (p.dk.dkFair ?? p.dk.fairOver)) >= 0.03) {
    const now = p.dk.dkFair ?? p.dk.fairOver;
    const up = now > p.dk.openFairOver;
    t.push(`<span class="tag ${e && (e.side === 'Over') === up ? 'good' : 'warn'}">DK odds moving to ${up ? 'Over' : 'Under'} (${pct(p.dk.openFairOver)} → ${pct(now)})</span>`);
  }
  // Other sportsbooks' opinion (priced once a day): agree = more trust, disagree = less.
  if (p.market?.books?.length && e) {
    const avg = p.market.books.reduce((s, b) => s + b.fair, 0) / p.market.books.length;
    const theirs = e.side === 'Over' ? avg : 1 - avg;
    const list = p.market.books.map((b) => `${b.book} ${pct(e.side === 'Over' ? b.fair : 1 - b.fair)}`).join(', ');
    const agree = theirs >= S.breakeven / 100;
    t.push(`<span class="tag ${agree ? 'good' : 'warn'}" title="${esc(list)}">${agree ? 'Other books agree' : 'Other books disagree'}: ${pct(theirs)} at ${p.market.books.length} book${p.market.books.length > 1 ? 's' : ''} (${esc(list)})</span>`);
  }
  if (!p.pp && overrides[pid(p)] == null && !p.stale) { const fo0 = overAt(p.dk?.fairOver, p.dk?.line, lineOf(p), p.stat); if (fo0 != null && Math.max(fo0, 1 - fo0) > 0.62) t.push('<span class="tag warn">Lopsided DraftKings odds: PrizePicks probably has a different line. Type it in to see the edge.</span>'); }
  // Research-backed cautions.
  if (/rec_yds|rush_yds/.test(p.stat) && p.dk.line < 20) t.push(`<span class="tag ${e?.side === 'Under' ? 'good' : 'warn'}">Low yardage line: unders hit more often here</span>`);
  if (p.stat === 'saves') t.push('<span class="tag warn">Confirm the starting goalie before betting</span>');
  const g = gameById(p.gameId);
  if (g && (g.home.abbr === p.team || g.away.abbr === p.team)) {
    const isHome = g.home.abbr === p.team;
    if ((isHome && g.homeB2B) || (!isHome && g.awayB2B)) t.push('<span class="tag warn">Back-to-back (tired legs)</span>');
    if ((isHome && g.awayB2B) || (!isHome && g.homeB2B)) t.push('<span class="tag good">Opponent on back-to-back</span>');
    if (g.weather && !g.indoor) t.push(`<span class="tag info">${esc(g.weather.text)} ${g.weather.temp ?? ''}°</span>`);
    if (g.lines?.total) t.push(`<span class="tag">Game total ${g.lines.total}</span>`);
    if (g.lines?.spread != null && Math.abs(g.lines.spread) >= 10) t.push('<span class="tag warn">Possible blowout (starters may sit late)</span>');
  }
  if (p.hits?.vsOppN >= 2) t.push(`<span class="tag ${p.hits.vsOpp >= 0.6 ? 'good' : p.hits.vsOpp <= 0.4 ? 'bad' : ''}">vs ${esc(p.opp)}: ${pct(p.hits.vsOpp)} over (${p.hits.vsOppN} games)</span>`);
  return t.join('');
}

function bars(p) {
  if (!p.hits?.last10?.length) return '';
  const line = lineOf(p);
  const vals = [...p.hits.last10].reverse();
  const max = Math.max(...vals, line) || 1;
  return `<div class="bars" title="Last ${vals.length} games, oldest to newest. Green = over ${line}">${vals
    .map((v) => `<i class="${v > line ? 'hit' : ''}" style="height:${Math.max(4, (v / max) * 100)}%" title="${v}"></i>`).join('')}</div>`;
}

function hitGrid(p) {
  if (!p.hits) return '<div class="small" style="margin-top:6px">No game log yet.</div>';
  const line = lineOf(p);
  const vals = p.hits.last10 || [];
  // Recompute the last-10 rate if you changed the line.
  const l10 = line === p.line ? p.hits.l10 : vals.length ? vals.filter((v) => v > line).length / vals.length : null;
  const c = (x) => (x == null ? '' : x >= 0.6 ? 'green' : x <= 0.4 ? 'red' : '');
  return `<div class="grid3">
    <div><b class="${c(p.hits.l5)}">${pct(line === p.line ? p.hits.l5 : null)}</b><span class="small">Last 5</span></div>
    <div><b class="${c(l10)}">${pct(l10)}</b><span class="small">Last 10</span></div>
    <div><b class="${c(p.hits.l20)}">${pct(line === p.line ? p.hits.l20 : null)}</b><span class="small">Last 20</span></div>
  </div><div class="small" style="margin-top:4px">10-game average: <b>${p.hits.avg10}</b> vs line ${line}</div>`;
}

function propCard(p) {
  const e = edgeOf(p);
  const side = e?.side || 'Over';
  const u = units(e?.edge);
  const unit$ = (S.bankroll || 0) / 100;
  const inSlip = slipSide(pid(p)) != null;
  const g = gameById(p.gameId);
  const liveTxt = p.live && g ? ` · <span class="green">LIVE ${esc(g.away.abbr)} ${g.away.score ?? ''}-${g.home.score ?? ''} ${esc(g.home.abbr)}</span>` : '';
  return `<div class="card">
    <div class="between">
      <div>
        <div class="name">${esc(p.player)} <span class="small">${esc(p.team || '')}${p.opp ? ' vs ' + esc(p.opp) : ''} · ${esc(p.league)}${liveTxt}</span></div>
        <div class="small">${esc(p.statLabel)} · line <b style="color:var(--text)">${e ? e.line : p.dk.line}</b> <span>(${lineSource(p)})</span></div>
        <div class="small">DraftKings ${p.dk.line}: Over ${odds(p.dk.over)} / Under ${odds(p.dk.under)}${p.dk.updated ? ` · odds changed ${ago(p.dk.updated)}` : ''}</div>
        <div class="small">${p.pp ? '<span class="green">✓ On the PrizePicks board this morning</span>' : 'PrizePicks board not checked for this stat. Confirm it\'s listed.'} · Seen on DraftKings ${ago(D.updated)}</div>
      </div>
      <span class="pill ${side === 'Over' ? 'over' : 'under'}">${side === 'Over' ? 'MORE' : 'LESS'}</span>
    </div>
    ${e ? `<div class="row" style="margin-top:8px;gap:14px">
      <div><div class="big ${e.edge > 0 ? 'green' : 'red'}">${pct(e.prob, 1)}</div><div class="small">fair chance</div></div>
      <div><div class="big ${e.edge > 0 ? 'green' : 'red'}">${e.edge > 0 ? '+' : ''}${(e.edge * 100).toFixed(1)}%</div><div class="small">edge vs ${S.breakeven}%</div></div>
      ${u ? `<div><div class="big">${u}u</div><div class="small">≈ $${(u * unit$).toFixed(2)}</div></div>` : ''}
    </div>` : ''}
    ${hitGrid(p)}
    ${bars(p)}
    <div class="tags">${propTags(p, e)}</div>
    <div class="row" style="margin-top:10px;justify-content:flex-end;flex-wrap:wrap">
      <button class="mini" data-ppline="${esc(pid(p))}">PrizePicks line different?</button>
      <button class="mini" data-pick="${esc(pid(p))}" data-side="${side}">${inSlip ? '✓ In slip' : '+ Slip'}</button>
      <button class="mini" data-log='${esc(JSON.stringify({ league: p.league, kind: p.statLabel, desc: `${p.player} ${side === 'Over' ? 'More' : 'Less'} ${e ? e.line : p.dk.line} ${p.statLabel}`, edge: e ? +(e.edge * 100).toFixed(1) : '' }))}'>+ My Bets</button>
    </div>
  </div>`;
}

const gameById = (id) => (id ? D?.games?.find((g) => g.id === id) : null);

// ---------- Correlated picks ----------
function correlated(list) {
  const out = [];
  const good = list.filter((p) => { const e = edgeOf(p); return e && e.edge > -0.01; });
  for (let i = 0; i < good.length; i++) {
    for (let j = i + 1; j < good.length; j++) {
      const a = good[i], b = good[j];
      if (a.league !== b.league || a.gameId !== b.gameId || a.athleteId === b.athleteId) continue;
      const ea = edgeOf(a), eb = edgeOf(b);
      const sameTeam = a.team && a.team === b.team;
      const g = gameById(a.gameId);
      let why = null;
      const has = (x, y, s1, s2) => (s1.includes(x.stat) && s2.includes(y.stat)) || (s1.includes(y.stat) && s2.includes(x.stat));
      if (a.league === 'NFL' && sameTeam && ea.side === 'Over' && eb.side === 'Over' && has(a, b, ['pass_yds', 'pass_cmp', 'pass_td', 'pass_att'], ['rec_yds', 'rec']))
        why = 'QB + his receiver: when the QB throws a lot, his receivers catch a lot.';
      else if (a.league === 'NHL' && !sameTeam && ea.side === 'Over' && eb.side === 'Over' && has(a, b, ['saves'], ['sog']))
        why = 'Goalie saves + a shooter on the other team: more shots means more saves.';
      else if (a.league === 'NBA' && sameTeam && ea.side === 'Over' && eb.side === 'Over' && has(a, b, ['ast', 'pa', 'pra'], ['pts', 'threes']))
        why = 'Passer + scorer on the same team: assists turn into teammate points.';
      else if (a.league === 'NBA' && ea.side === 'Over' && eb.side === 'Over' && g?.lines?.total >= 232)
        why = `High-scoring game (total ${g.lines.total}): overs tend to hit together.`;
      else if (a.league === 'NFL' && ea.side === 'Under' && eb.side === 'Under' && g?.weather && !g.indoor && /rain|snow|wind/i.test(g.weather.text || ''))
        why = `Bad weather (${g.weather.text}): yardage unders pair well.`;
      if (why) out.push({ a, b, why, score: ea.edge + eb.edge });
    }
  }
  return out.sort((x, y) => y.score - x.score).slice(0, 12);
}

// ---------- Slip builder: chance to cash and expected value ----------
// PrizePicks standard payouts (check the app, they change sometimes).
const PAYOUTS = {
  power: { 2: { 2: 3 }, 3: { 3: 6 }, 4: { 4: 10 }, 5: { 5: 20 }, 6: { 6: 37.5 } },
  flex: { 2: { 2: 2, 1: 0.5 }, 3: { 3: 3, 2: 1 }, 4: { 4: 6, 3: 1.5 }, 5: { 5: 10, 4: 2, 3: 0.4 }, 6: { 6: 25, 5: 2, 4: 0.4 } },
};
function hitDist(probs) { // chance of exactly k hits
  let d = [1];
  for (const p of probs) { const n = new Array(d.length + 1).fill(0); d.forEach((v, k) => { n[k] += v * (1 - p); n[k + 1] += v * p; }); d = n; }
  return d;
}
function viewSlip(all) {
  const picks = slip.map((x) => { const p = all.find((q) => pid(q) === slipId(x)); if (!p) return null; const sd = x.split('#')[1]; return { p, side: sd && sd !== 'auto' ? sd : edgeOf(p)?.side || 'Over' }; }).filter(Boolean);
  let h = `<h2>Bet slip (${picks.length})</h2>`;
  if (!picks.length) return h + '<div class="note">Tap More or Less on any pick to add it. You\'ll see your chance to cash and whether the entry is worth playing.</div>';
  const probs = picks.map((x) => probFor(x.p, x.side) ?? 0.5);
  const d = hitDist(probs);
  const n = picks.length;
  const rows = ['power', 'flex'].map((kind) => {
    const pay = PAYOUTS[kind][n];
    if (!pay) return '';
    const ev = Object.entries(pay).reduce((s, [k, m]) => s + d[k] * m, 0) - 1;
    const cash = Object.keys(pay).reduce((s, k) => s + d[k], 0);
    return `<tr><td>${n}-pick ${kind === 'power' ? 'Power' : 'Flex'}</td><td class="num">${pct(cash, 1)}</td><td class="num ${ev > 0 ? 'green' : 'red'}">${ev > 0 ? '+' : ''}${(ev * 100).toFixed(1)}%</td></tr>`;
  }).join('');
  h += `<div class="card">${picks.map(({ p, side }) => { const pr = probFor(p, side); return `<div class="sliprow">${headshot(p, 'hs sm')}<div style="flex:1;min-width:0"><b>${esc(p.player)}</b><div class="small">${side === 'Over' ? 'More' : 'Less'} ${lineOf(p)} ${esc(p.statLabel)} · <span class="${pr >= S.breakeven / 100 ? 'green' : 'red'}">${pct(pr)}</span></div></div><button class="mini" data-pick="${esc(pid(p))}" data-side="${side}">✕</button></div>`; }).join('')}
    ${rows ? `<table style="margin-top:8px"><tr><th>Entry</th><th class="num">Chance to cash</th><th class="num">Expected return</th></tr>${rows}</table>
    <div class="small" style="margin-top:6px">Expected return above 0% means the entry is worth playing over the long run. Assumes picks are independent; correlated pairs do a bit better.</div>` : '<div class="small">PrizePicks entries need 2 to 6 picks.</div>'}
    <div style="text-align:right;margin-top:8px"><button class="mini" id="clearSlip">Clear slip</button></div></div>`;
  return h;
}

// ---------- Categories ----------
const CATS = [
  ['Points', ['pts', 'goals']], ['Rebounds', ['reb']], ['Assists', ['ast']], ['Threes', ['threes']],
  ['Combos', ['pra', 'pr', 'pa', 'ra']], ['Defense', ['stl', 'blk', 'stocks', 'tov', 'tackles', 'solo_tkl', 'sacks']],
  ['Passing', ['pass_yds', 'pass_td', 'pass_att', 'pass_cmp', 'ints', 'pass_rush_yds']], ['Rushing', ['rush_yds', 'rush_att', 'rush_rec_yds']],
  ['Receiving', ['rec_yds', 'rec']], ['Shots', ['sog', 'hits', 'nhl_blk']], ['Goalie', ['saves']], ['Kicking', ['kick_pts', 'xp', 'fg']],
];
const catOf = (stat) => (CATS.find(([, s]) => s.includes(stat)) || ['Other'])[0];
let bestCat = 'All';
let openProps = new Set(); // expanded rows
let gameSection = 'best';
const route = () => { const m = location.hash.match(/^#game\/(.+)$/); return m ? { game: decodeURIComponent(m[1]) } : {}; };

// One compact line per prop; tap to open the full card.
// ---------- Favorites and photos ----------
let favs = new Set(JSON.parse(localStorage.getItem('bf.favs') || '[]'));
const saveFavs = () => localStorage.setItem('bf.favs', JSON.stringify([...favs]));
const favKey = (p) => `${p.league}|${p.athleteId}`;
const isFav = (p) => favs.has(favKey(p));
const starBtn = (p) => `<button class="star ${isFav(p) ? 'on' : ''}" data-fav="${esc(favKey(p))}" aria-label="Favorite">${isFav(p) ? '★' : '☆'}</button>`;
const headshot = (p, cls = 'hs') => p.athleteId ? `<img class="${cls}" loading="lazy" alt="" src="https://a.espncdn.com/i/headshots/${p.league.toLowerCase()}/players/full/${esc(p.athleteId)}.png" onerror="this.style.visibility='hidden'">` : '';
const edgeBadge = (e, p) => p?.stale ? '<span class="eb none" title="Odds out of date">old</span>' : !e ? '<span class="eb none">–</span>' : `<span class="eb ${e.edge >= 0.04 ? 'strong' : e.edge > 0 ? 'slight' : 'none'}">${e.edge > 0 ? '+' : ''}${(e.edge * 100).toFixed(1)}%</span>`;

// A More / Less button like a sportsbook odds button. Shows the fair chance; the app's side is outlined.
function pickBtn(p, side, e) {
  const prob = p.stale ? null : probFor(p, side);
  const on = slipSide(pid(p));
  const sel = on === side || (on === 'auto' && e?.side === side);
  const best = e && e.side === side && e.edge > 0;
  return `<button class="ob ${sel ? 'sel' : ''} ${best ? 'best' : ''}" data-pick="${esc(pid(p))}" data-side="${side}"><small>${side === 'Over' ? 'More' : 'Less'}</small><b>${prob == null ? '–' : pct(prob)}</b></button>`;
}
function propRow(p, { showGame = false, statFirst = false } = {}) {
  const e = edgeOf(p);
  const id = pid(p);
  const open = openProps.has(id);
  const g = showGame ? gameById(p.gameId) : null;
  const l10 = p.hits?.last10?.length ? p.hits.last10.filter((v) => v > lineOf(p)).length + '/' + p.hits.last10.length : '–';
  return `<div class="prow ${open ? 'open' : ''}" data-open="${esc(id)}">
    ${statFirst ? '' : headshot(p)}
    <div class="pmain">
      <div class="pname">${statFirst ? `${esc(p.statLabel)} ${e ? e.line : p.dk.line}` : esc(p.player)}${p.injury ? ' <span class="red">⚠</span>' : ''}</div>
      <div class="small">${statFirst ? `DK O ${odds(p.dk.over)} / U ${odds(p.dk.under)}` : `<b class="statln">${esc(p.statLabel)} ${e ? e.line : p.dk.line}</b>`}${g ? ` · ${esc(g.away.abbr)} @ ${esc(g.home.abbr)}` : p.team ? ` · ${esc(p.team)}` : ''} · L10 ${l10}</div>
      <div class="small">${edgeBadge(e, p)}${p.pp ? ' <span class="tag good" style="font-size:10px">PP ✓</span>' : ''}</div>
    </div>
    <div class="obtns">${pickBtn(p, 'Over', e)}${pickBtn(p, 'Under', e)}</div>
    ${statFirst ? '' : starBtn(p)}
  </div>${open ? `<div class="pexpand">${propCard(p)}</div>` : ''}`;
}
const rows = (list, opts) => [...list].sort((x, y) => isFav(y) - isFav(x)).map((p) => propRow(p, opts)).join('');
// Only bets you can still place: game not started (except on Live), player not ruled out.
const available = (p) => { const g = gameById(p.gameId); if (!g || g.state === 'post') return false; if (!p.live && g.state !== 'pre') return false; return !(p.injury && /^out$|doubtful|suspen/i.test(p.injury.status || '')); };
const ago = (iso) => { if (!iso) return ''; const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} d ago`; };
const starters = (list) => (S.bench ? list : list.filter((p) => p.role !== 'bench')).filter(available);
const byEdge = (list) => list.filter((p) => edgeOf(p)).sort((a, b) => edgeOf(b).edge - edgeOf(a).edge);
const seg = (name, items, cur) => `<div class="chips seg">${items.map(([k, label]) => `<button data-${name}="${esc(k)}" class="${k === cur ? 'on' : ''}">${esc(label)}</button>`).join('')}</div>`;

// Public (share of bets) vs Money (share of dollars) for one market, both sides.
function splitBlock(g, market, compact = false) {
  const rs = (g.splits || []).filter((r) => r.market === market);
  if (rs.length < 2) return '';
  const [a, b] = rs;
  const bar = (label, x, y, cls) => `<div class="sbar"><span class="slabel">${label}</span><div class="meter2"><i class="${cls}" style="width:${x}%"></i></div><span class="sval">${x}% / ${y}%</span></div>`;
  return `<div class="splitblk ${compact ? 'compact' : ''}">
    <div class="between small"><b style="color:var(--text)">${esc(a.side)}</b>${compact ? `<span>${esc(market)}</span>` : ''}<b style="color:var(--text)">${esc(b.side)}</b></div>
    ${bar('Public (bets)', a.betsPct, b.betsPct, 'pub')}
    ${bar('Money', a.handlePct, b.handlePct, 'mon')}
  </div>`;
}

function moneySignals(g) {
  const out = [];
  for (const r of g.splits || []) {
    const diff = r.handlePct - r.betsPct;
    if (diff >= 10) out.push({ g, r, kind: 'Sharp money', text: `${r.handlePct}% of the money on only ${r.betsPct}% of bets`, w: diff });
    if (r.open != null && r.odds != null && r.betsPct <= 40 && r.odds < r.open) out.push({ g, r, kind: 'Reverse line move', text: `Odds moved ${odds(r.open)} → ${odds(r.odds)} toward this side with only ${r.betsPct}% of bets`, w: 50 });
    if (r.betsPct >= 75) out.push({ g, r, kind: 'Public heavy', text: `${r.betsPct}% of bets here. Books often shade these lines.`, w: r.betsPct - 60 });
  }
  return out;
}
const signalCard = (f, showGame = true) => `<div class="card"><div class="between"><div class="name">${esc(f.r.side)} <span class="small">${esc(f.r.market)} ${odds(f.r.odds)}</span></div><span class="tag ${f.kind === 'Public heavy' ? 'warn' : 'good'}">${f.kind}</span></div>
  ${showGame ? `<div class="small">${esc(f.g.away.name)} @ ${esc(f.g.home.name)}</div>` : ''}<div style="margin-top:6px">${esc(f.text)}</div></div>`;

function lineText(g) {
  if (!g.lines) return '<div class="small">No DraftKings line yet.</div>';
  const mv = g.open && (g.open.spread !== g.lines.spread || g.open.total !== g.lines.total)
    ? ` <span class="amber">(opened ${g.open.spread ?? '–'} / ${g.open.total ?? '–'})</span>` : '';
  return `<div class="small">${esc(g.lines.details || '')} · Total ${g.lines.total ?? '–'} · ML ${esc(g.away.abbr)} ${odds(g.lines.awayML)} / ${esc(g.home.abbr)} ${odds(g.lines.homeML)}${mv}</div>`;
}
const when = (g) => new Date(g.start).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const dayLabel = (d) => { const x = new Date(d); const t = new Date(); const diff = Math.round((new Date(x.toDateString()) - new Date(t.toDateString())) / 864e5); return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : x.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }); };

// ---------- Games (home): live games first, then by start time ----------
function gameCard(g) {
  const props = (D.props || []).filter((p) => p.gameId === g.id);
  const best = byEdge(starters(props)).filter((p) => edgeOf(p).edge > 0);
  const top = best[0];
  const sig = moneySignals(g).length;
  const live = g.state === 'in';
  const L = g.lines || {};
  // Spread per team from DraftKings' "SA -6.5" text: the named team is the favorite.
  const favAbbr = (L.details || '').split(' ')[0];
  const sp = L.spread != null ? Math.abs(L.spread) : null;
  const spreadFor = (t) => sp == null ? '–' : sp === 0 ? 'PK' : t.abbr === favAbbr ? `-${sp}` : `+${sp}`;
  const cell = (v) => `<div class="ob static"><b>${v}</b></div>`;
  const team = (t, side) => `<div class="tm">${t.logo ? `<img src="${esc(t.logo)}" alt="">` : ''}<div class="tmn"><b>${esc(t.name)}</b><small>${esc(t.record || '')}</small></div>${live ? `<span class="score">${t.score ?? ''}</span>` : ''}</div>
      ${cell(spreadFor(t), '')}${cell(L.total != null ? (side === 'away' ? 'O ' : 'U ') + L.total : '–', '')}${cell(odds(side === 'away' ? L.awayML : L.homeML), '')}`;
  return `<a class="ev ${live ? 'livecard' : ''}" href="#game/${encodeURIComponent(g.id)}">
    <div class="evhead"><span class="lgb">${esc(g.league)}</span>${live ? `<span class="livepill"><span class="dot"></span>LIVE</span> <span>${esc(g.statusText || '')}</span>` : `<span>${when(g)}</span>`}
      <span class="evmore">${best.length ? `<b>${best.length}</b> best bets` : `${props.filter(available).length} props`} ›</span></div>
    <div class="evgrid"><div></div><div class="colh">Spread</div><div class="colh">Total</div><div class="colh">Money</div>
      ${team(g.away, 'away')}${team(g.home, 'home')}
    </div>
    ${(g.splits || []).length ? splitBlock(g, g.league === 'NFL' ? 'Spread' : 'Moneyline', true) : ''}
    <div class="evfoot">
      ${top ? `<span class="toppick">🔥 ${esc(top.player)} ${edgeOf(top).side === 'Over' ? 'More' : 'Less'} ${edgeOf(top).line} ${esc(top.statLabel)} <b class="green">${pct(edgeOf(top).prob)}</b></span>` : '<span class="small">No picks above break-even yet</span>'}
      <span class="evtags">${sig ? `<span class="tag info">${sig} money</span>` : ''}${!live && (g.awayB2B || g.homeB2B) ? '<span class="tag warn">B2B</span>' : ''}${g.weather && !g.indoor ? `<span class="tag info">${esc(g.weather.text)}</span>` : ''}</span>
    </div>
  </a>`;
}
function viewGames() {
  const all = (D.games || []).filter(inLeague);
  const live = all.filter((g) => g.state === 'in').sort((a, b) => new Date(a.start) - new Date(b.start));
  const upcoming = all.filter((g) => g.state === 'pre').sort((a, b) => new Date(a.start) - new Date(b.start));
  let h = '';
  const favProps = byEdge((D.props || []).filter(inLeague).filter((p) => isFav(p) && available(p)));
  if (favProps.length) {
    const seen = new Set(); const firstEach = favProps.filter((p) => !seen.has(favKey(p)) && seen.add(favKey(p)));
    h += `<h2>★ Your players today</h2>` + rows(firstEach.slice(0, 10), { showGame: true }) + '<div class="small" style="margin:-2px 2px 10px">Their best prop each. Tap a game for the rest.</div>';
  }
  if (live.length) {
    const ago = Math.round((Date.now() - new Date(D.updated)) / 60000);
    h += `<h2><span class="dot"></span>Live now</h2><div class="small" style="margin:-4px 2px 8px">Live data is from ${ago} min ago. Check the line in the app before betting.</div>` + live.map(gameCard).join('');
  }
  if (!upcoming.length && !live.length) return '<div class="empty">No upcoming games found.</div>';
  let lastDay = null;
  for (const g of upcoming) {
    const day = dayLabel(g.start);
    if (day !== lastDay) { h += `<h2>${day}</h2>`; lastDay = day; }
    h += gameCard(g);
  }
  return h;
}

// ---------- One game ----------
function viewGame(id) {
  const g = gameById(id);
  if (!g) return '<div class="empty">That game is no longer on the board. <a href="#">Back to games</a></div>';
  const props = (D.props || []).filter((p) => p.gameId === g.id);
  const best = byEdge(starters(props)).filter((p) => edgeOf(p).edge > 0);
  let h = `<a class="back" href="#">‹ All games</a>
  <div class="card gamehead">
    <div class="between">
      <div class="tcol">${g.away.logo ? `<img src="${esc(g.away.logo)}" alt="">` : ''}<b>${esc(g.away.abbr)}</b><span class="small">${esc(g.away.record || '')}</span>${g.state !== 'pre' ? `<span class="big">${g.away.score ?? ''}</span>` : ''}</div>
      <div class="small" style="text-align:center">${g.state === 'in' ? `<span class="tag good">LIVE</span><br>${esc(g.statusText || '')}` : esc(g.league) + '<br>' + when(g)}<br>@</div>
      <div class="tcol">${g.home.logo ? `<img src="${esc(g.home.logo)}" alt="">` : ''}<b>${esc(g.home.abbr)}</b><span class="small">${esc(g.home.record || '')}</span>${g.state !== 'pre' ? `<span class="big">${g.home.score ?? ''}</span>` : ''}</div>
    </div>
    <div style="margin-top:8px">${lineText(g)}</div>
  </div>`;
  h += seg('gsec', [['best', `Best Bets (${best.length})`], ['money', 'Public & Money'], ['players', 'Players & Props'], ['teams', 'Team Stats'], ['injuries', 'Injuries']], gameSection);

  if (gameSection === 'best') {
    if (g.state === 'in') {
      const movers = props.filter((p) => available(p) && p.seenFirst?.line != null && p.seenFirst.line !== p.dk.line)
        .sort((a, b) => Math.abs(b.dk.line - b.seenFirst.line) / (b.seenFirst.line || 1) - Math.abs(a.dk.line - a.seenFirst.line) / (a.seenFirst.line || 1));
      if (movers.length) h += `<h3>Biggest live line moves</h3><div class="card"><table><tr><th>Player</th><th>Stat</th><th class="num">Pregame</th><th class="num">Now</th></tr>${movers.slice(0, 10).map((p) => `<tr><td>${esc(p.player)}</td><td>${esc(p.statLabel)}</td><td class="num">${p.seenFirst.line}</td><td class="num">${p.dk.line}</td></tr>`).join('')}</table></div>`;
    }
    if (!best.length) {
      const close = byEdge(starters(props)).slice(0, 8);
      h += close.length ? '<div class="note">Nothing clears your break-even in this game right now. These are the closest picks. Everything else is under Players &amp; Props.</div><h3>Closest picks</h3>' + rows(close)
        : '<div class="empty">No props posted for this game yet. They usually appear the day before.</div>';
    }
    for (const [cat] of [...CATS, ['Other']]) {
      const list = best.filter((p) => catOf(p.stat) === cat);
      if (list.length) h += `<h3>${cat}</h3>` + rows(list);
    }
    const pairs = correlated(byEdge(starters(props)).slice(0, 60));
    if (pairs.length) h += '<h3>Correlated pairs</h3>' + pairs.map(pairCard).join('');
  } else if (gameSection === 'players') {
    for (const side of ['away', 'home']) {
      const t = g[side];
      const mine = props.filter((p) => p.team === t.abbr && available(p));
      const players = [...new Set(mine.map((p) => p.player))]
        .map((name) => ({ name, list: mine.filter((p) => p.player === name) }))
        .sort((a, b) => isFav(b.list[0]) - isFav(a.list[0]) || (b.list[0].importance ?? 0) - (a.list[0].importance ?? 0));
      const card = ({ name, list }) => {
        const pp = list.sort((a, b) => CATS.findIndex(([c]) => c === catOf(a.stat)) - CATS.findIndex(([c]) => c === catOf(b.stat)));
        return `<details class="player"><summary>${headshot(pp[0], 'hs sm')}<b>${esc(name)}</b> ${starBtn(pp[0])} <span class="small">${pp.length} props${pp.some((p) => edgeOf(p)?.edge > 0) ? ' · <span class="green">has edge</span>' : ''}${pp[0].injury ? ` · <span class="red">${esc(pp[0].injury.status)}</span>` : ''}</span></summary>${rows(pp, { statFirst: true })}</details>`;
      };
      h += `<h2>${esc(t.name)}</h2>`;
      if (!players.length) h += '<div class="small">No props posted yet.</div>';
      const key = players.filter((x) => x.list[0].role !== 'bench'), bench = players.filter((x) => x.list[0].role === 'bench');
      h += key.map(card).join('');
      if (bench.length) h += `<details class="bench"><summary>Bench and depth players (${bench.length})</summary>${bench.map(card).join('')}</details>`;
    }
    const unknown = props.filter((p) => p.team !== g.home.abbr && p.team !== g.away.abbr && available(p));
    if (unknown.length) h += '<h2>Other players</h2>' + rows(unknown);
  } else if (gameSection === 'teams') {
    h += teamCompare(g);
  } else if (gameSection === 'money') {
    h += `<div class="note"><b>Public (bets)</b> = share of tickets at DraftKings. <b>Money</b> = share of dollars. When Money is well above Public on a side, bigger (often sharper) bettors are on it.</div>`;
    if (!(g.splits || []).length) h += '<div class="empty">DraftKings hasn\'t posted public and money splits for this game yet. They usually appear a day or two before the game.</div>';
    for (const m of ['Moneyline', 'Spread', 'Total']) {
      const blk = splitBlock(g, m);
      if (blk) {
        const rs = g.splits.filter((r) => r.market === m);
        h += `<h3>${m}</h3><div class="card">${blk}<div class="small" style="margin-top:6px">${rs.map((r) => `${esc(r.side)} ${odds(r.odds)}${r.open != null && r.open !== r.odds ? ` (was ${odds(r.open)})` : ''}`).join(' · ')}</div></div>`;
      }
    }
    const sigs = moneySignals(g);
    if (sigs.length) h += '<h3>Signals</h3>' + sigs.sort((a, b) => b.w - a.w).map((f) => signalCard(f, false)).join('');
  } else if (gameSection === 'injuries') {
    for (const side of ['away', 'home']) {
      const list = (D.injuries || []).filter((i) => i.league === g.league && i.team === g[side].name);
      h += `<h2>${esc(g[side].name)}</h2>` + (list.length ? list.map((i) => `<div class="card"><div class="between"><b>${esc(i.player)}</b><span class="tag ${/out/i.test(i.status) ? 'bad' : 'warn'}">${esc(i.status)}</span></div><div class="small">${esc(i.pos || '')} ${esc(i.note || '')}</div></div>`).join('') : '<div class="small">No injuries listed.</div>');
    }
  }
  return h;
}

function teamCompare(g) {
  const a = g.away, b = g.home;
  let h = `<div class="card"><table><tr><th></th><th class="num">${esc(a.abbr)}</th><th class="num">${esc(b.abbr)}</th></tr>
    <tr><td>Record</td><td class="num">${esc(a.record || '–')}</td><td class="num">${esc(b.record || '–')}</td></tr>
    <tr><td>Road / Home</td><td class="num">${esc(a.awayRecord || '–')}</td><td class="num">${esc(b.homeRecord || '–')}</td></tr>
    <tr><td>Back-to-back</td><td class="num">${g.awayB2B ? 'Yes' : 'No'}</td><td class="num">${g.homeB2B ? 'Yes' : 'No'}</td></tr>`;
  const labels = [...new Set([...(a.stats || []), ...(b.stats || [])].map((s) => s.label))];
  for (const l of labels) {
    const va = a.stats?.find((s) => s.label === l)?.value ?? '–', vb = b.stats?.find((s) => s.label === l)?.value ?? '–';
    h += `<tr><td>${esc(l)}</td><td class="num">${esc(va)}</td><td class="num">${esc(vb)}</td></tr>`;
  }
  h += '</table></div>';
  if (g.weather && !g.indoor) h += `<div class="card"><b>Weather</b><div class="small">${esc(g.weather.text)} ${g.weather.temp ?? ''}° at ${esc(g.venue || '')}</div></div>`;
  for (const t of [a, b]) {
    if (!t.leaders?.length) continue;
    h += `<h3>${esc(t.name)} leaders</h3><div class="card"><table>${t.leaders.map((l) => `<tr><td>${esc(l.label)}</td><td>${esc(l.player)}</td><td class="num">${esc(l.value)}</td></tr>`).join('')}</table></div>`;
  }
  if (!labels.length && !a.leaders?.length) h += '<div class="small">ESPN hasn\'t posted season stats for this matchup yet.</div>';
  return h;
}

const pairCard = (x) => `<div class="card"><div class="name">${esc(x.a.player)} ${edgeOf(x.a).side === 'Over' ? 'More' : 'Less'} ${edgeOf(x.a).line} ${esc(x.a.statLabel)}<br>+ ${esc(x.b.player)} ${edgeOf(x.b).side === 'Over' ? 'More' : 'Less'} ${edgeOf(x.b).line} ${esc(x.b.statLabel)}</div><div class="small" style="margin-top:4px">${esc(x.why)}</div></div>`;

// ---------- Overall best bets ----------
function viewBest() {
  const all = starters((D.props || []).filter(inLeague).filter((p) => !p.live));
  const best = byEdge(all).filter((p) => edgeOf(p).edge > 0);
  const cats = ['All', ...(favs.size ? ['Favs'] : []), ...CATS.map(([c]) => c).filter((c) => best.some((p) => catOf(p.stat) === c)), 'Pairs', 'Money'];
  if (!cats.includes(bestCat)) bestCat = 'All';
  let h = `<h2>Overall best bets</h2>` + seg('bcat', cats.map((c) => [c, c === 'All' ? `All (${best.length})` : c === 'Money' ? 'Sharp money' : c === 'Favs' ? '★ Favorites' : c]), bestCat);
  if (bestCat === 'All') {
    h += `<div class="small" style="margin:6px 2px">Every game, ranked by edge vs your ${S.breakeven}% break-even. Tap a pick for details.</div>`;
    h += rows(best.slice(0, 40), { showGame: true }) || '<div class="empty">No picks above break-even right now. Props usually post in the morning on game days.</div>';
  } else if (bestCat === 'Favs') {
    const list = byEdge(all.filter(isFav));
    h += rows(list.slice(0, 60), { showGame: true }) || '<div class="empty">Tap ☆ next to a player to add favorites.</div>';
  } else if (bestCat === 'Pairs') {
    const pairs = correlated(byEdge(all).slice(0, 100));
    h += pairs.map(pairCard).join('') || '<div class="empty">No correlated pairs right now.</div>';
  } else if (bestCat === 'Money') {
    const games = (D.games || []).filter(inLeague).filter((g) => g.state !== 'post');
    const sigs = games.flatMap(moneySignals).sort((a, b) => b.w - a.w);
    h += sigs.map((f) => signalCard(f)).join('') || '<div class="empty">No strong money signals right now.</div>';
  } else {
    h += rows(best.filter((p) => catOf(p.stat) === bestCat).slice(0, 40), { showGame: true });
  }
  return h;
}

function viewPlayers() {
  const all = (D.props || []).filter(inLeague);
  const q = playerQuery.trim().toLowerCase();
  let h = `<input id="playerSearch" type="search" placeholder="Search a player or team…" value="${esc(playerQuery)}" autocomplete="off" />`;
  if (!q) {
    const favList = [...new Map(all.filter(isFav).map((p) => [favKey(p), p])).values()];
    if (favList.length) h += `<h2>★ Favorites</h2>` + favList.map((p) => `<button class="chiprow" data-q="${esc(p.player)}">${headshot(p, 'hs sm')}<b>${esc(p.player)}</b> <span class="small">${esc(p.team || '')}</span></button>`).join('');
    const hot = starters(all).filter((p) => !p.live && p.hits?.l10 != null && (p.hits.l10 >= 0.8 || p.hits.l10 <= 0.2)).sort((a, b) => Math.abs(b.hits.l10 - 0.5) - Math.abs(a.hits.l10 - 0.5));
    h += `<h2>Hot streaks</h2><div class="small" style="margin:0 2px 6px">Over this line in 8+ of the last 10.</div>` + (rows(hot.filter((p) => p.hits.l10 >= 0.8).slice(0, 25), { showGame: true }) || '<div class="small">None right now.</div>');
    h += `<h2>Cold streaks</h2><div class="small" style="margin:0 2px 6px">Under this line in 8+ of the last 10.</div>` + (rows(hot.filter((p) => p.hits.l10 <= 0.2).slice(0, 25), { showGame: true }) || '<div class="small">None right now.</div>');
    return h;
  }
  const teamGames = (D.games || []).filter(inLeague).filter((g) => g.state !== 'post' && [g.home, g.away].some((t) => (t.name || '').toLowerCase().includes(q) || (t.abbr || '').toLowerCase() === q));
  if (teamGames.length) h += '<h2>Teams</h2>' + teamGames.map(gameCard).join('');
  const list = all.filter((p) => p.player.toLowerCase().includes(q) && available(p));
  const inj = (D.injuries || []).filter((i) => (i.player || '').toLowerCase().includes(q));
  if (list.length || inj.length) h += '<h2>Players</h2>';
  h += inj.map((i) => `<div class="card"><div class="between"><div class="name">${esc(i.player)}</div><span class="tag bad">${esc(i.status)}</span></div><div class="small">${esc(i.team)} · ${esc(i.note)}</div></div>`).join('');
  h += rows(list, { showGame: true });
  if (!teamGames.length && !list.length && !inj.length) h += '<div class="empty">Nothing found. Try a last name or a team like "Lakers".</div>';
  return h;
}

function profit(b) {
  if (b.result === 'win') return (Number(b.toWin) || 0) - Number(b.stake);
  if (b.result === 'loss') return -Number(b.stake);
  return 0;
}
// ---------- The app's own track record (every pick it showed, graded from box scores) ----------
function appRecord() {
  const R = D?.record;
  if (!R || !R.all?.picks) return `<h2>The app's record</h2><div class="note">Starting today, every pick the app shows is saved and graded after the game. Check back tomorrow for its first results.</div>`;
  const line = (name, r) => !r || !r.picks ? '' : `<tr><td>${esc(name)}</td><td class="num">${r.wins}-${r.losses}${r.pushes ? '-' + r.pushes : ''}</td><td class="num ${r.winPct == null ? '' : r.winPct >= R.breakeven ? 'green' : 'red'}">${r.winPct == null ? '–' : pct(r.winPct, 1)}</td><td class="num">${r.beatClose == null ? '–' : pct(r.beatClose)}</td><td class="num">${r.pending}</td></tr>`;
  const a = R.all;
  return `<h2>The app's record</h2><div class="card">
    <div class="small">Every pick that beat 54.2% when it showed up, since ${esc(new Date(R.since).toLocaleDateString([], { month: 'short', day: 'numeric' }))}. Picks need to win more than ${pct(R.breakeven, 1)} to make money on 5 or 6-pick Flex.</div>
    <div class="stats" style="margin-top:8px;grid-template-columns:repeat(3,1fr)">
      <div><div class="small">Won</div><div class="big ${a.winPct == null ? '' : a.winPct >= R.breakeven ? 'green' : 'red'}">${a.winPct == null ? '–' : pct(a.winPct, 1)}</div></div>
      <div><div class="small">Record</div><div class="big">${a.wins}-${a.losses}</div></div>
      <div><div class="small">Beat the closing line</div><div class="big">${a.beatClose == null ? '–' : pct(a.beatClose)}</div></div>
    </div>
    <table style="margin-top:8px"><tr><th></th><th class="num">W-L</th><th class="num">Won</th><th class="num">Beat close</th><th class="num">Pending</th></tr>
      ${line('Last 7 days', R.week)}${Object.entries(R.byLeague || {}).map(([k, r]) => line(k, r)).join('')}${line('Overs', R.bySide?.Over)}${line('Unders', R.bySide?.Under)}${line('Other books checked', R.byBooks?.checked)}${line('DraftKings only', R.byBooks?.dkOnly)}
    </table>
    <div class="small" style="margin-top:6px">Beating the closing line means the odds moved toward the pick before the game. It's the best early sign the picks are good, because wins and losses take hundreds of picks to mean anything.</div>
    ${R.recent?.length ? `<details style="margin-top:8px"><summary>Recent graded picks</summary><table>${R.recent.map((k) => `<tr><td>${esc(k.player)} ${k.side === 'Over' ? 'More' : 'Less'} ${k.line} ${esc(k.stat)}</td><td class="num">${k.value ?? '–'}</td><td class="num ${k.outcome === 'win' ? 'green' : k.outcome === 'loss' ? 'red' : ''}">${k.outcome === 'win' ? 'W' : k.outcome === 'loss' ? 'L' : 'P'}</td></tr>`).join('')}</table></details>` : ''}
  </div>`;
}

function viewLog() {
  const list = bets.filter(inLeague).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const settled = list.filter((b) => b.result === 'win' || b.result === 'loss');
  const staked = settled.reduce((s, b) => s + Number(b.stake), 0);
  const pl = settled.reduce((s, b) => s + profit(b), 0);
  const wins = settled.filter((b) => b.result === 'win').length;
  const unit = (S.bankroll || 0) / 100;
  const group = (keyFn) => {
    const m = {};
    for (const b of settled) { const k = keyFn(b) || 'Other'; (m[k] ||= { n: 0, w: 0, pl: 0, st: 0 }); m[k].n++; m[k].st += Number(b.stake); m[k].pl += profit(b); if (b.result === 'win') m[k].w++; }
    return Object.entries(m).sort((a, b) => b[1].pl - a[1].pl);
  };
  const tbl = (rows) => `<table><tr><th>Type</th><th class="num">W-L</th><th class="num">Profit</th><th class="num">ROI</th></tr>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v.w}-${v.n - v.w}</td><td class="num ${v.pl >= 0 ? 'green' : 'red'}">${money(v.pl)}</td><td class="num">${v.st ? ((v.pl / v.st) * 100).toFixed(0) + '%' : '–'}</td></tr>`).join('')}</table>`;
  let h = `<div class="stats">
    <div class="card"><div class="small">Profit</div><div class="big ${pl >= 0 ? 'green' : 'red'}">${money(pl)}</div></div>
    <div class="card"><div class="small">Record</div><div class="big">${wins}-${settled.length - wins}</div></div>
    <div class="card"><div class="small">ROI</div><div class="big">${staked ? ((pl / staked) * 100).toFixed(1) + '%' : '–'}</div></div>
    <div class="card"><div class="small">1 unit (1% of $${S.bankroll})</div><div class="big">$${unit.toFixed(2)}</div></div>
  </div>` + appRecord() + `<h2>Your bets</h2>
  <div class="note" style="margin-top:10px"><b>Bankroll guide:</b> bet 0.5 to 2 units per entry based on the edge shown on each pick. Never more than 5% of your bankroll on one day's slate. If you drop 20%, cut your unit size until you're back.</div>
  <div class="row" style="gap:8px;margin:10px 0"><button class="primary" id="addBet">+ Log a bet</button><button class="ghost" id="exportBets">Back up</button><button class="ghost" id="importBets">Import / Restore</button></div>`;
  if (settled.length >= 2) {
    const seq = [...settled].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    let run = 0; const pts = seq.map((b) => (run += profit(b)));
    const lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), span = hi - lo || 1;
    const xy = pts.map((v, i) => `${(i / (pts.length - 1)) * 300},${66 - ((v - lo) / span) * 62}`).join(' ');
    const zero = 66 - ((0 - lo) / span) * 62;
    h += `<h3>Profit over time</h3><div class="card"><svg class="spark" viewBox="0 0 300 70" preserveAspectRatio="none"><line x1="0" x2="300" y1="${zero}" y2="${zero}" stroke="#2a2f3a" stroke-dasharray="4 4"/><polyline fill="none" stroke="${run >= 0 ? '#2ecc71' : '#ff5c5c'}" stroke-width="2" vector-effect="non-scaling-stroke" points="${xy}"/></svg><div class="small">${seq[0].date} to ${seq[seq.length - 1].date} · ${money(run)}</div></div>`;
  }
  if (settled.length) {
    h += `<h3>By sportsbook</h3><div class="card">${tbl(group((b) => b.book))}</div>`;
    h += `<h3>By sport</h3><div class="card">${tbl(group((b) => b.league))}</div>`;
    h += `<h3>By bet type</h3><div class="card">${tbl(group((b) => b.kind || 'Other'))}</div>`;
    const withEdge = settled.filter((b) => b.edge !== '' && b.edge != null);
    if (withEdge.length >= 5) h += `<h3>Did the edge work?</h3><div class="card">${tbl(group((b) => (Number(b.edge) > 0 ? 'Picks with an edge' : 'Picks without an edge')))}</div>`;
  }
  h += `<h3>History</h3>` + (list.map((b) => `<div class="card" data-edit="${b.id}"><div class="between"><div><div class="name">${esc(b.desc)}</div><div class="small">${esc(b.date)} · ${esc(b.book)} · ${esc(b.league)} · ${esc(b.kind || '')} · ${money(Number(b.stake))}</div></div>
    <span class="tag ${b.result === 'win' ? 'good' : b.result === 'loss' ? 'bad' : ''}">${b.result === 'pending' ? 'Pending' : b.result === 'push' ? 'Push' : money(profit(b))}</span></div></div>`).join('') || '<div class="empty">No bets yet. Tap "+ Add to My Bets" on any pick, or "Log a bet".</div>');
  return h;
}

// ---------- Rendering ----------
function slipBar() {
  const bar = $('#slipbar');
  if (!bar) return;
  if (!slip.length || !D) { bar.hidden = true; return; }
  const n = slip.length;
  const picks = slip.map((x) => { const p = (D.props || []).find((q) => pid(q) === slipId(x)); if (!p) return null; const sd = x.split('#')[1]; return probFor(p, sd && sd !== 'auto' ? sd : edgeOf(p)?.side || 'Over'); }).filter((x) => x != null);
  const d = hitDist(picks);
  const evs = ['flex', 'power'].map((k) => { const pay = PAYOUTS[k][picks.length]; return pay ? Object.entries(pay).reduce((s0, [h, m]) => s0 + d[h] * m, 0) - 1 : null; }).filter((x) => x != null);
  const ev = evs.length ? Math.max(...evs) : null;
  bar.hidden = false;
  bar.innerHTML = `<span class="slipcount">${n}</span><span>Bet slip</span><span class="slipev ${ev == null ? '' : ev > 0 ? 'green' : 'red'}">${ev == null ? 'Add 2+ picks' : `Best entry ${ev > 0 ? '+' : ''}${(ev * 100).toFixed(1)}%`}</span><span class="small">View ›</span>`;
}
function openSlip() { $('#slipBody').innerHTML = viewSlip(D?.props || []); $('#slipSheet').showModal(); }
function render() {
  slipBar();
  const r = route();
  $$('#tabs button').forEach((b) => b.classList.toggle('on', r.game ? b.dataset.tab === 'games' : b.dataset.tab === S.tab));
  $$('#leagueChips button').forEach((b) => b.classList.toggle('on', b.dataset.lg === S.league));
  $('#leagueChips').style.display = r.game ? 'none' : '';
  document.body.classList.toggle('ingame', !!r.game);
  document.body.classList.toggle('light', S.theme === 'light');
  if (!r.game && S.tab === 'log') { $('#view').innerHTML = viewLog(); return; }
  if (!D) { $('#view').innerHTML = '<div class="empty">Couldn\'t load data. Check back after the next update.</div>'; $('#updated').textContent = 'No data'; return; }
  const ago = Math.round((Date.now() - new Date(D.updated)) / 60000);
  $('#updated').textContent = `Updated ${ago < 1 ? 'just now' : ago < 60 ? ago + ' min ago' : Math.round(ago / 60) + ' hr ago'} · ${new Date(D.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  if (r.game) { $('#view').innerHTML = viewGame(r.game); return; }
  const v = { games: viewGames, best: viewBest, players: viewPlayers }[S.tab] || viewGames;
  $('#view').innerHTML = v();
  if (S.tab === 'players') {
    const inp = $('#playerSearch');
    inp.addEventListener('input', () => { playerQuery = inp.value; const pos = inp.selectionStart; render(); const n = $('#playerSearch'); n.focus(); n.setSelectionRange(pos, pos); });
  }
}
window.addEventListener('hashchange', () => { if (route().game) gameSection = 'best'; render(); scrollTo(0, 0); });

// ---------- Events ----------
$('#slipbar').addEventListener('click', openSlip);
$('#slipSheet').addEventListener('click', (e) => {
  if (e.target === $('#slipSheet') || e.target.closest('#closeSlip')) { $('#slipSheet').close(); return; }
  const pk = e.target.closest('[data-pick]');
  if (pk) { toggleSlip(pk.dataset.pick, pk.dataset.side); render(); $('#slipBody').innerHTML = viewSlip(D?.props || []); if (!slip.length) $('#slipSheet').close(); return; }
  if (e.target.closest('#clearSlip')) { slip = []; saveSlip(); render(); $('#slipSheet').close(); }
});
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.tab = b.dataset.tab; saveSettings(); if (location.hash) location.hash = ''; render(); scrollTo(0, 0); });
$('#leagueChips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.league = b.dataset.lg; saveSettings(); render(); });
$('#view').addEventListener('click', (e) => {
  const pk = e.target.closest('[data-pick]');
  if (pk) { e.preventDefault(); e.stopPropagation(); toggleSlip(pk.dataset.pick, pk.dataset.side); render(); return; }
  const fv = e.target.closest('[data-fav]');
  if (fv) { e.preventDefault(); e.stopPropagation(); const k = fv.dataset.fav; favs.has(k) ? favs.delete(k) : favs.add(k); saveFavs(); render(); return; }
  const qb = e.target.closest('[data-q]'); if (qb) { playerQuery = qb.dataset.q; render(); return; }
  const gs = e.target.closest('[data-gsec]'); if (gs) { gameSection = gs.dataset.gsec; render(); return; }
  const bc = e.target.closest('[data-bcat]'); if (bc) { bestCat = bc.dataset.bcat; render(); return; }
  if (e.target.closest('.pexpand button, .pexpand a')) { /* buttons inside an open card handled below */ }
  else { const op = e.target.closest('[data-open]'); if (op) { const id = op.dataset.open; openProps.has(id) ? openProps.delete(id) : openProps.add(id); render(); return; } }
  const sb = e.target.closest('[data-slip]');
  if (sb) { const id = sb.dataset.slip; slip = slip.includes(id) ? slip.filter((x) => x !== id) : slip.concat(id).slice(-6); saveSlip(); render(); return; }
  if (e.target.closest('#clearSlip')) { slip = []; saveSlip(); render(); return; }
  const pl = e.target.closest('[data-ppline]');
  if (pl) {
    const id = pl.dataset.ppline;
    const v = prompt('PrizePicks line for this pick (leave empty to reset):', overrides[id] ?? '');
    if (v === null) return;
    if (v.trim() === '' || !Number.isFinite(Number(v))) delete overrides[id]; else overrides[id] = Number(v);
    saveOverrides(); render(); return;
  }
  const lb = e.target.closest('[data-log]'); if (lb) { openLog(JSON.parse(lb.dataset.log)); return; }
  if (e.target.closest('#addBet')) { openLog({}); return; }
  const ed = e.target.closest('[data-edit]'); if (ed) { openLog(bets.find((b) => b.id === ed.dataset.edit)); return; }
  if (e.target.closest('#exportBets')) {
    const blob = new Blob([JSON.stringify(bets, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `my-bets-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    return;
  }
  if (e.target.closest('#importBets')) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,.csv,application/json,text/csv';
    inp.onchange = async () => {
      try {
        const text = await inp.files[0].text();
        const arr = text.trim().startsWith('[') ? JSON.parse(text) : csvToBets(text);
        if (Array.isArray(arr)) { const ids = new Set(bets.map((b) => b.id)); bets = bets.concat(arr.filter((b) => !ids.has(b.id))); saveBets(); render(); alertSoft(`Imported ${arr.length} bets.`); }
      } catch { alertSoft('Could not read that file.'); }
    };
    inp.click();
  }
});

// Reads a CSV export (Pikkit, a sportsbook, or a spreadsheet). Column names are matched loosely.
function csvToBets(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter(Boolean);
  const split = (l) => { const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };
  const head = split(lines[0]).map((x) => x.toLowerCase());
  const col = (...names) => head.findIndex((h) => names.some((n) => h.includes(n)));
  const c = { date: col('date', 'placed', 'time'), book: col('book', 'sportsbook', 'site'), league: col('league', 'sport'), desc: col('desc', 'bet', 'pick', 'selection', 'event'),
    kind: col('type', 'market'), stake: col('stake', 'wager', 'risk', 'amount'), toWin: col('payout', 'return', 'to win', 'towin'), result: col('result', 'status', 'outcome') };
  return lines.slice(1).map((l, i) => {
    const r = split(l); const g = (k) => (c[k] >= 0 ? r[c[k]] : '');
    const res = g('result').toLowerCase();
    const d = new Date(g('date'));
    return {
      id: 'imp' + i + Math.random().toString(36).slice(2, 7),
      date: isNaN(d) ? '' : d.toLocaleDateString('en-CA'), book: g('book') || 'Other', league: (g('league') || 'Other').toUpperCase(),
      desc: g('desc') || 'Imported bet', kind: g('kind'), stake: parseFloat(g('stake').replace(/[$,]/g, '')) || 0,
      toWin: parseFloat(g('toWin').replace(/[$,]/g, '')) || '',
      result: /won|win/.test(res) ? 'win' : /lost|loss|lose/.test(res) ? 'loss' : /push|void|refund|cancel/.test(res) ? 'push' : 'pending', edge: '',
    };
  });
}
function alertSoft(msg) { const n = document.createElement('div'); n.className = 'toast'; n.textContent = msg; document.body.appendChild(n); setTimeout(() => n.remove(), 2500); }

function openLog(b = {}) {
  const f = $('#logForm');
  f.reset();
  const isEdit = !!b.id;
  $('#logTitle').textContent = isEdit ? 'Edit bet' : 'Log a bet';
  $('#logDelete').style.display = isEdit ? '' : 'none';
  const vals = { book: 'PrizePicks', league: S.league === 'ALL' ? 'NBA' : S.league, date: new Date().toLocaleDateString('en-CA'), result: 'pending', ...b };
  for (const [k, v] of Object.entries(vals)) if (f.elements[k]) f.elements[k].value = v ?? '';
  $('#logDialog').showModal();
}
$('#logDialog').addEventListener('close', () => {
  const rv = $('#logDialog').returnValue;
  const f = $('#logForm');
  const id = f.elements.id.value;
  if (rv === 'delete' && id) { bets = bets.filter((b) => b.id !== id); saveBets(); render(); return; }
  if (rv !== 'save') return;
  const b = Object.fromEntries(new FormData(f).entries());
  b.id = id || Math.random().toString(36).slice(2);
  bets = bets.filter((x) => x.id !== b.id).concat(b);
  saveBets();
  render();
});

$('#searchBtn').addEventListener('click', () => { S.tab = 'players'; saveSettings(); if (location.hash) location.hash = ''; render(); setTimeout(() => $('#playerSearch')?.focus(), 50); });
$('#settingsBtn').addEventListener('click', () => {
  $('#setBreakeven').value = S.breakeven; $('#setBankroll').value = S.bankroll; $('#setBench').checked = !!S.bench; $('#setTheme').value = S.theme || 'dark';
  $('#sourceList').innerHTML = D ? D.sources.map((s) => `<div>${s.ok ? '✅' : '❌'} ${esc(s.name)}${s.ok ? '' : ` <span class="red">(${esc(s.status)})</span>`}</div>`).join('') + (D.oddsApiCreditsLeft != null ? `<div>The Odds API credits left (estimate): ${D.oddsApiCreditsLeft}</div>` : '') : 'No data loaded.';
  $('#settings').showModal();
});
$('#settings').addEventListener('close', () => {
  S.breakeven = Number($('#setBreakeven').value) || 54.2; S.bankroll = Number($('#setBankroll').value) || 0; S.bench = $('#setBench').checked; S.theme = $('#setTheme').value; saveSettings(); render();
});

// Refresh when you come back to the app.
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
load();
