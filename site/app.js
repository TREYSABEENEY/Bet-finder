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
  { breakeven: 54.2, bankroll: 500, league: 'ALL', tab: 'edges' },
  JSON.parse(localStorage.getItem('bf.settings') || '{}'),
);
const saveSettings = () => localStorage.setItem('bf.settings', JSON.stringify(S));
let bets = JSON.parse(localStorage.getItem('bf.bets') || '[]');
const saveBets = () => localStorage.setItem('bf.bets', JSON.stringify(bets));

let D = null; // the data
let playerQuery = '';
let moneyMode = 'flags';

async function load() {
  try {
    const r = await fetch('data/latest.json?t=' + Date.now());
    D = await r.json();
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
  const line = lineOf(p);
  const fo = overAt(p.dk?.fairOver, p.dk?.line, line, p.stat);
  if (fo == null) return null;
  const side = fo >= 0.5 ? 'Over' : 'Under';
  const prob = side === 'Over' ? fo : 1 - fo;
  return { side, prob, edge: prob - S.breakeven / 100, line };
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
  if (p.injury) t.push(`<span class="tag bad">⚠ ${esc(p.injury.status)}${p.injury.note ? ': ' + esc(p.injury.note.slice(0, 60)) : ''}</span>`);
  if (p.teammatesOut?.length) t.push(`<span class="tag warn" title="${esc(p.teammatesOut.join(', '))}">Teammates out: ${esc(p.teammatesOut.slice(0, 3).join(', '))}${p.teammatesOut.length > 3 ? '…' : ''}</span>`);
  if (p.dk.openLine != null && p.dk.openLine !== p.dk.line) {
    const up = p.dk.line > p.dk.openLine;
    t.push(`<span class="tag ${e && (e.side === 'Over') === up ? 'good' : 'warn'}">DK line moved ${p.dk.openLine} → ${p.dk.line} (money on ${up ? 'Over' : 'Under'})</span>`);
  } else if (p.dk.openFairOver != null && Math.abs(p.dk.openFairOver - p.dk.fairOver) >= 0.03) {
    const up = p.dk.fairOver > p.dk.openFairOver;
    t.push(`<span class="tag ${e && (e.side === 'Over') === up ? 'good' : 'warn'}">DK odds moving to ${up ? 'Over' : 'Under'} (${pct(p.dk.openFairOver)} → ${pct(p.dk.fairOver)})</span>`);
  }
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
  const inSlip = slip.includes(pid(p));
  const g = gameById(p.gameId);
  const liveTxt = p.live && g ? ` · <span class="green">LIVE ${esc(g.away.abbr)} ${g.away.score ?? ''}-${g.home.score ?? ''} ${esc(g.home.abbr)}</span>` : '';
  return `<div class="card">
    <div class="between">
      <div>
        <div class="name">${esc(p.player)} <span class="small">${esc(p.team || '')}${p.opp ? ' vs ' + esc(p.opp) : ''} · ${esc(p.league)}${liveTxt}</span></div>
        <div class="small">${esc(p.statLabel)} · line <b style="color:var(--text)">${e ? e.line : p.dk.line}</b> <span>(${lineSource(p)})</span></div>
        <div class="small">DraftKings ${p.dk.line}: Over ${odds(p.dk.over)} / Under ${odds(p.dk.under)}</div>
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
      <button class="mini" data-slip="${esc(pid(p))}">${inSlip ? '✓ In slip' : '+ Slip'}</button>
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
  flex: { 3: { 3: 3, 2: 1 }, 4: { 4: 6, 3: 1.5 }, 5: { 5: 10, 4: 2, 3: 0.4 }, 6: { 6: 25, 5: 2, 4: 0.4 } },
};
function hitDist(probs) { // chance of exactly k hits
  let d = [1];
  for (const p of probs) { const n = new Array(d.length + 1).fill(0); d.forEach((v, k) => { n[k] += v * (1 - p); n[k + 1] += v * p; }); d = n; }
  return d;
}
function viewSlip(all) {
  const picks = slip.map((id) => all.find((p) => pid(p) === id)).filter(Boolean);
  let h = `<h2>My slip (${picks.length})</h2>`;
  if (!picks.length) return h + '<div class="note">Tap "+ Slip" on picks to build an entry. You\'ll see your chance to cash and whether it\'s worth playing.</div>';
  const probs = picks.map((p) => edgeOf(p)?.prob ?? 0.5);
  const d = hitDist(probs);
  const n = picks.length;
  const rows = ['power', 'flex'].map((kind) => {
    const pay = PAYOUTS[kind][n];
    if (!pay) return '';
    const ev = Object.entries(pay).reduce((s, [k, m]) => s + d[k] * m, 0) - 1;
    const cash = Object.keys(pay).reduce((s, k) => s + d[k], 0);
    return `<tr><td>${n}-pick ${kind === 'power' ? 'Power' : 'Flex'}</td><td class="num">${pct(cash, 1)}</td><td class="num ${ev > 0 ? 'green' : 'red'}">${ev > 0 ? '+' : ''}${(ev * 100).toFixed(1)}%</td></tr>`;
  }).join('');
  h += `<div class="card">${picks.map((p) => { const e = edgeOf(p); return `<div class="between" style="margin-bottom:6px"><div><b>${esc(p.player)}</b> ${e?.side === 'Over' ? 'More' : 'Less'} ${e?.line ?? p.dk.line} ${esc(p.statLabel)} <span class="small">${pct(e?.prob)}</span></div><button class="mini" data-slip="${esc(pid(p))}">✕</button></div>`; }).join('')}
    ${rows ? `<table style="margin-top:8px"><tr><th>Entry</th><th class="num">Chance to cash</th><th class="num">Expected return</th></tr>${rows}</table>
    <div class="small" style="margin-top:6px">Expected return above 0% means the entry is worth playing over the long run. Assumes picks are independent; correlated pairs do a bit better.</div>` : '<div class="small">PrizePicks entries need 2 to 6 picks.</div>'}
    <div style="text-align:right;margin-top:8px"><button class="mini" id="clearSlip">Clear slip</button></div></div>`;
  return h;
}

// ---------- Views ----------
function viewEdges() {
  const all = (D.props || []).filter(inLeague).filter((p) => !p.live);
  const ranked = all.filter((p) => edgeOf(p)).sort((a, b) => edgeOf(b).edge - edgeOf(a).edge);
  const positive = ranked.filter((p) => edgeOf(p).edge > 0);
  const pairs = correlated(ranked.slice(0, 80));
  let h = viewSlip(D.props || []);
  h += `<h2>Best picks</h2><div class="note">DraftKings' odds with their cut removed give each player's true chance. These picks beat your break-even of <b>${S.breakeven}%</b>.
    ${ranked.length ? ` ${positive.length} of ${ranked.length} props have an edge right now.` : ''} If PrizePicks shows a different line, tap "PrizePicks line different?" to recheck it.</div>`;
  if (!ranked.length) h += '<div class="empty">No props posted yet for upcoming games. They usually appear in the morning on game days.</div>';
  h += positive.slice(0, 50).map(propCard).join('');
  if (pairs.length) {
    h += `<h2>Correlated pairs</h2><div class="note">Two picks that tend to win together. PrizePicks may not allow some same-game combos.</div>`;
    h += pairs.map((x) => `<div class="card"><div class="name">${esc(x.a.player)} ${edgeOf(x.a).side === 'Over' ? 'More' : 'Less'} ${edgeOf(x.a).line} ${esc(x.a.statLabel)}<br>+ ${esc(x.b.player)} ${edgeOf(x.b).side === 'Over' ? 'More' : 'Less'} ${edgeOf(x.b).line} ${esc(x.b.statLabel)}</div><div class="small" style="margin-top:4px">${esc(x.why)}</div></div>`).join('');
  }
  return h;
}

function viewLive() {
  const live = (D.games || []).filter(inLeague).filter((g) => g.state === 'in');
  const ago = Math.round((Date.now() - new Date(D.updated)) / 60000);
  let h = `<div class="note">In-game scores and DraftKings live props. This data is from <b>${ago} min ago</b>, and live lines change every few seconds, so <b>always check the line in the app before betting</b>. Look for players whose live line dropped a lot after a slow start (a possible buy-low).</div>`;
  if (!live.length) return h + '<div class="empty">No games in progress right now.</div>';
  for (const g of live) {
    const props = (D.props || []).filter((p) => p.gameId === g.id);
    const movers = props.filter((p) => p.seenFirst?.line != null && p.seenFirst.line !== p.dk.line)
      .sort((a, b) => Math.abs(b.dk.line - b.seenFirst.line) / (b.seenFirst.line || 1) - Math.abs(a.dk.line - a.seenFirst.line) / (a.seenFirst.line || 1));
    h += `<div class="card"><div class="between"><div class="name">${esc(g.away.name)} ${g.away.score ?? ''} @ ${esc(g.home.name)} ${g.home.score ?? ''}</div><span class="tag good">${esc(g.statusText || 'LIVE')}</span></div>
      ${lineText(g)}
      ${movers.length ? `<h3>Biggest live line moves</h3><table><tr><th>Player</th><th>Stat</th><th class="num">Pregame</th><th class="num">Now</th><th class="num">Over</th></tr>${movers.slice(0, 12).map((p) => `<tr><td>${esc(p.player)}</td><td>${esc(p.statLabel)}</td><td class="num">${p.seenFirst.line}</td><td class="num">${p.dk.line}</td><td class="num">${pct(p.dk.fairOver)}</td></tr>`).join('')}</table>` : `<div class="small" style="margin-top:6px">${props.length ? `${props.length} live props, no big line moves yet.` : 'No live props posted for this game.'}</div>`}
    </div>`;
  }
  const liveProps = (D.props || []).filter(inLeague).filter((p) => p.live && edgeOf(p)?.edge > 0.02).sort((a, b) => edgeOf(b).edge - edgeOf(a).edge);
  if (liveProps.length) h += '<h2>Live props with an edge</h2>' + liveProps.slice(0, 20).map(propCard).join('');
  return h;
}

function viewMoney() {
  const games = (D.games || []).filter(inLeague).filter((g) => g.state !== 'post');
  const withSplits = games.filter((g) => g.splits?.length);
  let h = `<div class="note">Where people are betting at DraftKings. <b>Bets %</b> is how many tickets. <b>Money %</b> is how many dollars. When money % is much higher than bets %, bigger (often sharper) bettors are on that side.</div>`;
  if (!D.splits?.length) h += `<div class="empty">Betting splits didn't load on the last update. Check ⚙︎ → Data sources.</div>`;

  const flags = [];
  for (const g of withSplits) {
    for (const r of g.splits) {
      const diff = r.handlePct - r.betsPct;
      if (diff >= 10) flags.push({ g, r, kind: 'Sharp money', text: `${r.handlePct}% of the money on only ${r.betsPct}% of bets`, w: diff });
      if (r.open != null && r.odds != null && r.betsPct <= 40 && r.odds < r.open) flags.push({ g, r, kind: 'Reverse line move', text: `Odds moved ${odds(r.open)} → ${odds(r.odds)} toward this side even though only ${r.betsPct}% of bets are on it`, w: 50 });
      if (r.betsPct >= 75) flags.push({ g, r, kind: 'Public heavy', text: `${r.betsPct}% of bets on this side. Books often shade these lines.`, w: r.betsPct - 60 });
    }
  }
  h += `<div class="chips seg" style="margin-bottom:10px"><button data-mm="flags" class="${moneyMode === 'flags' ? 'on' : ''}">Signals</button><button data-mm="all" class="${moneyMode === 'all' ? 'on' : ''}">All games</button></div>`;
  if (moneyMode === 'flags') {
    if (!flags.length) h += `<div class="empty">No strong signals right now.</div>`;
    h += flags.sort((a, b) => b.w - a.w).map((f) => `<div class="card">
      <div class="between"><div class="name">${esc(f.r.side)} <span class="small">${esc(f.r.market)} ${odds(f.r.odds)}</span></div><span class="tag ${f.kind === 'Public heavy' ? 'warn' : 'good'}">${f.kind}</span></div>
      <div class="small">${esc(f.g.away.name)} @ ${esc(f.g.home.name)}</div>
      <div style="margin-top:6px">${esc(f.text)}</div></div>`).join('');
  } else {
    h += games.map((g) => {
      const rows = (g.splits || []).map((r) => `<tr><td>${esc(r.market)}</td><td>${esc(r.side)} <span class="small">${odds(r.odds)}${r.open != null && r.open !== r.odds ? ` (open ${odds(r.open)})` : ''}</span></td><td class="num">${r.betsPct}%</td><td class="num">${r.handlePct}%</td></tr>`).join('');
      return `<div class="card"><div class="name">${esc(g.away.name)} @ ${esc(g.home.name)}</div>${lineText(g)}
        ${rows ? `<table style="margin-top:8px"><tr><th>Market</th><th>Side</th><th class="num">Bets</th><th class="num">Money</th></tr>${rows}</table>` : '<div class="small" style="margin-top:6px">No splits posted for this game.</div>'}</div>`;
    }).join('');
  }
  return h;
}

function lineText(g) {
  if (!g.lines) return '<div class="small">No DraftKings line yet.</div>';
  const mv = g.open && (g.open.spread !== g.lines.spread || g.open.total !== g.lines.total)
    ? ` <span class="amber">(opened ${g.open.spread ?? '–'} / ${g.open.total ?? '–'})</span>` : '';
  return `<div class="small">${esc(g.lines.details || '')} · Total ${g.lines.total ?? '–'} · ML ${esc(g.away.abbr)} ${odds(g.lines.awayML)} / ${esc(g.home.abbr)} ${odds(g.lines.homeML)}${mv}</div>`;
}

function viewPlayers() {
  const all = (D.props || []).filter(inLeague);
  const q = playerQuery.trim().toLowerCase();
  let h = `<input id="playerSearch" placeholder="Search a player…" value="${esc(playerQuery)}" autocomplete="off" />`;
  if (!q) {
    const hot = all.filter((p) => !p.live).filter((p) => p.hits?.l10 >= 0.8 || p.hits?.l10 <= 0.2).sort((a, b) => Math.abs(b.hits.l10 - 0.5) - Math.abs(a.hits.l10 - 0.5));
    h += `<h2>Hot and cold streaks</h2><div class="note">Players who went over (green) or under (red) this line in 8+ of their last 10 games.</div>`;
    h += hot.slice(0, 40).map((p) => propCard(p)).join('') || '<div class="empty">No streaks found yet.</div>';
    return h;
  }
  const list = all.filter((p) => p.player.toLowerCase().includes(q));
  const inj = (D.injuries || []).filter((i) => (i.player || '').toLowerCase().includes(q));
  h += inj.map((i) => `<div class="card"><div class="between"><div class="name">${esc(i.player)}</div><span class="tag bad">${esc(i.status)}</span></div><div class="small">${esc(i.team)} · ${esc(i.note)}</div></div>`).join('');
  h += list.map((p) => propCard(p)).join('') || '<div class="empty">No props for that player right now.</div>';
  return h;
}

function viewGames() {
  const games = (D.games || []).filter(inLeague).filter((g) => g.state !== 'post').sort((a, b) => new Date(a.start) - new Date(b.start));
  if (!games.length) return '<div class="empty">No upcoming games found.</div>';
  const outs = (team, lg) => (D.injuries || []).filter((i) => i.league === lg && i.team === team && /out|doubtful|questionable/i.test(i.status || ''));
  return games.map((g) => {
    const when = new Date(g.start).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    const injList = (team) => outs(team, g.league).map((i) => `<span class="tag ${/out/i.test(i.status) ? 'bad' : 'warn'}">${esc(i.player)} (${esc(i.status)})</span>`).join('');
    return `<div class="card">
      <div class="between"><div class="name">${esc(g.away.name)} @ ${esc(g.home.name)}</div><span class="small">${esc(g.league)} · ${when}</span></div>
      ${lineText(g)}
      <div class="tags">${g.awayB2B ? `<span class="tag warn">${esc(g.away.abbr)} on back-to-back</span>` : ''}${g.homeB2B ? `<span class="tag warn">${esc(g.home.abbr)} on back-to-back</span>` : ''}
      ${g.weather && !g.indoor ? `<span class="tag info">${esc(g.weather.text)} ${g.weather.temp ?? ''}°</span>` : ''}${g.state === 'in' ? '<span class="tag good">LIVE</span>' : ''}</div>
      ${injList(g.away.name) ? `<div class="small" style="margin-top:8px">${esc(g.away.abbr)} injuries</div><div class="tags" style="margin-top:4px">${injList(g.away.name)}</div>` : ''}
      ${injList(g.home.name) ? `<div class="small" style="margin-top:8px">${esc(g.home.abbr)} injuries</div><div class="tags" style="margin-top:4px">${injList(g.home.name)}</div>` : ''}
    </div>`;
  }).join('');
}

function profit(b) {
  if (b.result === 'win') return (Number(b.toWin) || 0) - Number(b.stake);
  if (b.result === 'loss') return -Number(b.stake);
  return 0;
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
  </div>
  <div class="note" style="margin-top:10px"><b>Bankroll guide:</b> bet 0.5 to 2 units per entry based on the edge shown on each pick. Never more than 5% of your bankroll on one day's slate. If you drop 20%, cut your unit size until you're back.</div>
  <div class="row" style="gap:8px;margin:10px 0"><button class="primary" id="addBet">+ Log a bet</button><button class="ghost" id="exportBets">Back up</button><button class="ghost" id="importBets">Restore</button></div>`;
  if (settled.length) {
    h += `<h3>By sport</h3><div class="card">${tbl(group((b) => b.league))}</div>`;
    h += `<h3>By bet type</h3><div class="card">${tbl(group((b) => `${b.book} · ${b.kind || 'Other'}`))}</div>`;
    const withEdge = settled.filter((b) => b.edge !== '' && b.edge != null);
    if (withEdge.length >= 5) h += `<h3>Did the edge work?</h3><div class="card">${tbl(group((b) => (Number(b.edge) > 0 ? 'Picks with an edge' : 'Picks without an edge')))}</div>`;
  }
  h += `<h3>History</h3>` + (list.map((b) => `<div class="card" data-edit="${b.id}"><div class="between"><div><div class="name">${esc(b.desc)}</div><div class="small">${esc(b.date)} · ${esc(b.book)} · ${esc(b.league)} · ${esc(b.kind || '')} · ${money(Number(b.stake))}</div></div>
    <span class="tag ${b.result === 'win' ? 'good' : b.result === 'loss' ? 'bad' : ''}">${b.result === 'pending' ? 'Pending' : b.result === 'push' ? 'Push' : money(profit(b))}</span></div></div>`).join('') || '<div class="empty">No bets yet. Tap "+ Add to My Bets" on any pick, or "Log a bet".</div>');
  return h;
}

// ---------- Rendering ----------
function render() {
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  $$('#leagueChips button').forEach((b) => b.classList.toggle('on', b.dataset.lg === S.league));
  if (S.tab === 'log') { $('#view').innerHTML = viewLog(); return; }
  if (!D) { $('#view').innerHTML = '<div class="empty">Couldn\'t load data. Pull down to refresh, or check back after the next update.</div>'; $('#updated').textContent = 'No data'; return; }
  const ago = Math.round((Date.now() - new Date(D.updated)) / 60000);
  $('#updated').textContent = `Updated ${ago < 1 ? 'just now' : ago < 60 ? ago + ' min ago' : Math.round(ago / 60) + ' hr ago'} · ${new Date(D.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  const v = { edges: viewEdges, live: viewLive, money: viewMoney, players: viewPlayers, games: viewGames }[S.tab];
  $('#view').innerHTML = v();
  if (S.tab === 'players') {
    const inp = $('#playerSearch');
    inp.addEventListener('input', () => { playerQuery = inp.value; const pos = inp.selectionStart; render(); const n = $('#playerSearch'); n.focus(); n.setSelectionRange(pos, pos); });
  }
}

// ---------- Events ----------
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.tab = b.dataset.tab; saveSettings(); render(); scrollTo(0, 0); });
$('#leagueChips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.league = b.dataset.lg; saveSettings(); render(); });
$('#view').addEventListener('click', (e) => {
  const mm = e.target.closest('[data-mm]'); if (mm) { moneyMode = mm.dataset.mm; render(); return; }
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
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json';
    inp.onchange = async () => { try { const arr = JSON.parse(await inp.files[0].text()); if (Array.isArray(arr)) { const ids = new Set(bets.map((b) => b.id)); bets = bets.concat(arr.filter((b) => !ids.has(b.id))); saveBets(); render(); } } catch { /* ignore bad file */ } };
    inp.click();
  }
});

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
  S.tab = 'log'; saveSettings(); render();
});

$('#settingsBtn').addEventListener('click', () => {
  $('#setBreakeven').value = S.breakeven; $('#setBankroll').value = S.bankroll;
  $('#sourceList').innerHTML = D ? D.sources.map((s) => `<div>${s.ok ? '✅' : '❌'} ${esc(s.name)}${s.ok ? '' : ` <span class="red">(${esc(s.status)})</span>`}</div>`).join('') + (D.oddsApiCreditsLeft != null ? `<div>The Odds API credits left (estimate): ${D.oddsApiCreditsLeft}</div>` : '') : 'No data loaded.';
  $('#settings').showModal();
});
$('#settings').addEventListener('close', () => {
  S.breakeven = Number($('#setBreakeven').value) || 54.2; S.bankroll = Number($('#setBankroll').value) || 0; saveSettings(); render();
});

// Refresh when you come back to the app.
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
load();
