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
  { breakeven: 54.2, bankroll: 500, demons: false, noDK: false, league: 'ALL', tab: 'edges' },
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

// ---------- Edge math ----------
// Best side for a prop, its fair chance, and edge versus your break-even.
function edgeOf(p) {
  if (p.fairOver == null) return null;
  const side = p.fairOver >= 0.5 ? 'Over' : 'Under';
  const prob = side === 'Over' ? p.fairOver : 1 - p.fairOver;
  return { side, prob, edge: prob - S.breakeven / 100 };
}
// Bet size: quarter-Kelly style, in units (1 unit = 1% of bankroll), capped at 2 units.
function units(edge) {
  if (edge == null || edge <= 0) return 0;
  if (edge < 0.02) return 0.5;
  if (edge < 0.04) return 1;
  if (edge < 0.07) return 1.5;
  return 2;
}

function propTags(p, e) {
  const t = [];
  if (p.type && p.type !== 'standard') t.push(`<span class="tag vio">${esc(p.type)}</span>`);
  if (p.dk && !p.lineSameAsDK) {
    const gap = p.line - p.dk.line;
    t.push(`<span class="tag ${Math.abs(gap) >= 1 ? 'good' : 'info'}">Line gap: PP ${p.line} vs DK ${p.dk.line}</span>`);
  }
  if (p.injury) t.push(`<span class="tag bad">⚠ ${esc(p.injury.status)}</span>`);
  if (p.teammatesOut?.length) t.push(`<span class="tag warn" title="${esc(p.teammatesOut.join(', '))}">Teammates out: ${esc(p.teammatesOut.slice(0, 3).join(', '))}${p.teammatesOut.length > 3 ? '…' : ''}</span>`);
  if (p.move?.ppOpen != null && p.move.ppOpen !== p.line) t.push(`<span class="tag info">PP line moved ${p.move.ppOpen} → ${p.line}</span>`);
  if (p.move?.dkFairOpen != null && p.dk && Math.abs(p.move.dkFairOpen - p.dk.fairOver) >= 0.03) {
    const up = p.dk.fairOver > p.move.dkFairOpen;
    t.push(`<span class="tag ${(e && (e.side === 'Over') === up) ? 'good' : 'warn'}">DK moving to ${up ? 'Over' : 'Under'} (${pct(p.move.dkFairOpen)} → ${pct(p.dk.fairOver)})</span>`);
  }
  const g = gameById(p.gameId);
  if (g) {
    const isHome = g.home.abbr === p.team;
    if ((isHome && g.homeB2B) || (!isHome && g.awayB2B)) t.push('<span class="tag warn">Back-to-back</span>');
    if ((isHome && g.awayB2B) || (!isHome && g.homeB2B)) t.push('<span class="tag good">Opponent on back-to-back</span>');
    if (g.weather && !g.indoor) t.push(`<span class="tag info">${esc(g.weather.text)} ${g.weather.temp ?? ''}°</span>`);
    if (g.lines?.total) t.push(`<span class="tag">Game total ${g.lines.total}</span>`);
  }
  if (p.hits?.vsOppN >= 2) t.push(`<span class="tag ${p.hits.vsOpp >= 0.6 ? 'good' : p.hits.vsOpp <= 0.4 ? 'bad' : ''}">vs ${esc(p.opp)}: ${pct(p.hits.vsOpp)} over (${p.hits.vsOppN})</span>`);
  return t.join('');
}

function bars(p) {
  if (!p.hits?.last10?.length) return '';
  const vals = [...p.hits.last10].reverse();
  const max = Math.max(...vals, p.line) || 1;
  return `<div class="bars" title="Last ${vals.length} games, oldest to newest. Green = over ${p.line}">${vals
    .map((v) => `<i class="${v > p.line ? 'hit' : ''}" style="height:${Math.max(4, (v / max) * 100)}%" title="${v}"></i>`).join('')}</div>`;
}

function hitGrid(p) {
  if (!p.hits) return '<div class="small" style="margin-top:6px">No game log found yet.</div>';
  const c = (x) => (x == null ? '' : x >= 0.6 ? 'green' : x <= 0.4 ? 'red' : '');
  return `<div class="grid3">
    <div><b class="${c(p.hits.l5)}">${pct(p.hits.l5)}</b><span class="small">Last 5</span></div>
    <div><b class="${c(p.hits.l10)}">${pct(p.hits.l10)}</b><span class="small">Last 10</span></div>
    <div><b class="${c(p.hits.l20)}">${pct(p.hits.l20)}</b><span class="small">Last 20</span></div>
  </div><div class="small" style="margin-top:4px">10-game average: <b>${p.hits.avg10}</b> (line ${p.line})</div>`;
}

function propCard(p, { showLog = true } = {}) {
  const e = edgeOf(p);
  const side = e?.side || (p.hits?.l10 >= 0.5 ? 'Over' : 'Under');
  const u = units(e?.edge);
  const unit$ = (S.bankroll || 0) / 100;
  return `<div class="card">
    <div class="between">
      <div>
        <div class="name">${esc(p.player)} <span class="small">${esc(p.team || '')} ${esc(p.opp ? '· ' + p.opp : '')} · ${esc(p.league)}</span></div>
        <div class="small">${esc(p.statLabel)} · PrizePicks line <b style="color:var(--text)">${p.line}</b>${p.dk ? ` · DK ${p.dk.line} (O ${odds(p.dk.over)} / U ${odds(p.dk.under)})` : ''}</div>
      </div>
      <span class="pill ${side === 'Over' ? 'over' : 'under'}">${side === 'Over' ? 'MORE' : 'LESS'}</span>
    </div>
    ${e ? `<div class="row" style="margin-top:8px;gap:14px">
      <div><div class="big ${e.edge > 0 ? 'green' : 'red'}">${pct(e.prob, 1)}</div><div class="small">fair chance</div></div>
      <div><div class="big ${e.edge > 0 ? 'green' : 'red'}">${e.edge > 0 ? '+' : ''}${(e.edge * 100).toFixed(1)}%</div><div class="small">edge vs ${S.breakeven}%</div></div>
      ${u ? `<div><div class="big">${u}u</div><div class="small">≈ $${(u * unit$).toFixed(2)}</div></div>` : ''}
    </div>` : '<div class="small" style="margin-top:6px">No DraftKings odds for this prop. Judge it on the hit rates.</div>'}
    ${hitGrid(p)}
    ${bars(p)}
    <div class="tags">${propTags(p, e)}</div>
    ${showLog ? `<div style="margin-top:8px;text-align:right"><button class="mini" data-log='${esc(JSON.stringify({ league: p.league, kind: p.statLabel, desc: `${p.player} ${side === 'Over' ? 'More' : 'Less'} ${p.line} ${p.statLabel}`, edge: e ? +(e.edge * 100).toFixed(1) : '' }))}'>+ Add to My Bets</button></div>` : ''}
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
      if (a.league !== b.league) continue;
      const ea = edgeOf(a), eb = edgeOf(b);
      let why = null;
      const sameGame = a.gameId && a.gameId === b.gameId;
      const sameTeam = a.team && a.team === b.team;
      if (a.league === 'NFL' && sameTeam && ea.side === 'Over' && eb.side === 'Over') {
        const qb = (p) => ['pass_yds', 'pass_cmp', 'pass_td'].includes(p.stat);
        const wr = (p) => ['rec_yds', 'rec'].includes(p.stat);
        if ((qb(a) && wr(b)) || (qb(b) && wr(a))) why = 'QB + his receiver: when the QB throws a lot, his receivers catch a lot.';
      }
      if (a.league === 'NHL' && sameGame && !sameTeam && ea.side === 'Over' && eb.side === 'Over') {
        if ((a.stat === 'saves' && b.stat === 'sog') || (b.stat === 'saves' && a.stat === 'sog')) why = 'Goalie saves + opposing shooter: more shots means more saves.';
      }
      if (a.league === 'NBA' && sameGame && ea.side === b.side && ea.side === 'Over') {
        const g = gameById(a.gameId);
        if (g?.lines?.total >= 232) why = `High-scoring game (total ${g.lines.total}): overs tend to hit together.`;
      }
      if (a.league === 'NFL' && sameGame && ea.side === 'Under' && eb.side === 'Under') {
        const g = gameById(a.gameId);
        if (g?.weather && !g.indoor && /rain|snow|wind/i.test(g.weather.text || '')) why = `Bad weather (${g.weather.text}): passing/scoring unders pair well.`;
      }
      if (why) out.push({ a, b, why, score: ea.edge + eb.edge });
    }
  }
  return out.sort((x, y) => y.score - x.score).slice(0, 12);
}

// ---------- Views ----------
function viewEdges() {
  const all = (D.props || []).filter(inLeague).filter((p) => S.demons || p.type === 'standard').filter((p) => !p.isLive);
  const withDK = all.filter((p) => p.fairOver != null).sort((a, b) => edgeOf(b).edge - edgeOf(a).edge);
  const positive = withDK.filter((p) => edgeOf(p).edge > 0);
  const noDK = all.filter((p) => p.fairOver == null && p.hits?.l10 != null)
    .sort((a, b) => Math.abs(b.hits.l10 - 0.5) - Math.abs(a.hits.l10 - 0.5));
  const pairs = correlated(withDK.slice(0, 80));

  let h = `<div class="note">Picks where DraftKings' odds (with their cut removed) say the chance is better than your break-even of <b>${S.breakeven}%</b>.
  ${withDK.length ? `${positive.length} of ${withDK.length} matched props have an edge.` : ''}</div>`;

  if (!withDK.length) {
    h += `<div class="empty">No PrizePicks props matched to DraftKings odds right now.${all.length ? ' Turn on "Show props with no DraftKings match" in ⚙︎ to see hit-rate picks.' : ''}</div>`;
  }
  h += positive.slice(0, 60).map((p) => propCard(p)).join('');

  if (pairs.length) {
    h += `<h2>Correlated pairs</h2><div class="note">Two picks that tend to win together. Good for Power plays. PrizePicks may block some same-game combos.</div>`;
    h += pairs.map((x) => `<div class="card"><div class="name">${esc(x.a.player)} ${edgeOf(x.a).side === 'Over' ? 'More' : 'Less'} ${x.a.line} ${esc(x.a.statLabel)}<br>+ ${esc(x.b.player)} ${edgeOf(x.b).side === 'Over' ? 'More' : 'Less'} ${x.b.line} ${esc(x.b.statLabel)}</div><div class="small" style="margin-top:4px">${esc(x.why)}</div></div>`).join('');
  }
  if (S.noDK && noDK.length) {
    h += `<h2>No DraftKings odds: strongest hit rates</h2>`;
    h += noDK.slice(0, 40).map((p) => propCard(p)).join('');
  }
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
  const all = (D.props || []).filter(inLeague).filter((p) => S.demons || p.type === 'standard');
  const q = playerQuery.trim().toLowerCase();
  let h = `<input id="playerSearch" placeholder="Search a player…" value="${esc(playerQuery)}" autocomplete="off" />`;
  if (!q) {
    const hot = all.filter((p) => p.hits?.l10 >= 0.8 || p.hits?.l10 <= 0.2).sort((a, b) => Math.abs(b.hits.l10 - 0.5) - Math.abs(a.hits.l10 - 0.5));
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
  const v = { edges: viewEdges, money: viewMoney, players: viewPlayers, games: viewGames }[S.tab];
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
  $('#setDemons').checked = S.demons; $('#setNoDK').checked = S.noDK;
  $('#sourceList').innerHTML = D ? D.sources.map((s) => `<div>${s.ok ? '✅' : '❌'} ${esc(s.name)}${s.ok ? '' : ` <span class="red">(${esc(s.status)})</span>`}</div>`).join('') + (D.oddsApiCreditsLeft != null ? `<div>The Odds API credits left (estimate): ${D.oddsApiCreditsLeft}</div>` : '') : 'No data loaded.';
  $('#settings').showModal();
});
$('#settings').addEventListener('close', () => {
  S.breakeven = Number($('#setBreakeven').value) || 54.2; S.bankroll = Number($('#setBankroll').value) || 0;
  S.demons = $('#setDemons').checked; S.noDK = $('#setNoDK').checked; saveSettings(); render();
});

// Refresh when you come back to the app.
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
load();
