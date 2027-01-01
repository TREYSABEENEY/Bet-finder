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

let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; if (D) render(); });
function prepData(j) {
  for (const p of j.props || []) p.player = nameCase(p.player);
  return j;
}
async function load() {
  // Open instantly with the last data this phone saw, then swap in fresh data.
  let shown = false;
  if (!D && !$('#view').children.length) $('#view').innerHTML = skeleton();
  if (!D && 'caches' in window) {
    try {
      const c = await caches.match(new URL('data/latest.json', location.href).href);
      if (c) { D = prepData(await c.json()); D._cached = true; render(); shown = true; }
    } catch { /* no saved copy yet */ }
  }
  try {
    const r = await fetch('data/latest.json?t=' + Date.now());
    if (!r.ok) throw new Error(r.status);
    D = prepData(await r.json());
    const ids = new Set((D.props || []).map(pid));
    const kept = slip.filter((x) => ids.has(slipId(x)));
    if (kept.length !== slip.length) { slip = kept; saveSlip(); }
  } catch {
    if (!shown) D = null; else if (D) D._offline = true;
  }
  if (D) D._cached = false;
  render();
  liveTick();
}

const SOCCER = new Set(['EPL', 'LALIGA', 'UCL']);
const COLLEGE = new Set(['NCAAB', 'NCAAF']);
const LEAGUE_NAME = { EPL: 'Premier League', LALIGA: 'La Liga', UCL: 'Champions League', NCAAB: 'College Basketball', NCAAF: 'College Football' };
const inLeague = (x) => (S.league === 'ALL' && !COLLEGE.has(x.league)) || x.league === S.league || (S.league === 'SOCCER' && SOCCER.has(x.league));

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
// Move a fair Over chance from the book's line to another line.
// Small count stats (line 4.5 or less): Poisson, with whole-number pushes removed. Yardage: right-skewed
// (normal on the square-root scale). Everything else: normal. The research found these shapes fit real results better.
function poisOver(lam, L) {
  // P(X > L) given no push: for a whole-number L, a result of exactly L is a push.
  let pmf = Math.exp(-lam), cdf = 0;
  const k0 = Math.floor(L);
  for (let k = 0; k <= k0; k++) { if (k > 0) pmf *= lam / k; cdf += pmf; }
  const pEq = Number.isInteger(L) ? pmf : 0;
  const over = 1 - cdf;
  return over / (1 - pEq);
}
function shiftLine(pOver, L, T, stat = '') {
  if (pOver == null) return null;
  if (L === T) return pOver;
  if (!stat.includes('yds') && L <= 4.5 && T <= 6.5 && T >= 0) {
    let lo = 0.01, hi = 40;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (poisOver(m, L) < pOver) lo = m; else hi = m; }
    return poisOver((lo + hi) / 2, T);
  }
  if (stat.includes('yds') && L > 0 && T >= 0) {
    const sd = 0.28 * L + 5;
    const sdS = sd / (2 * Math.sqrt(L));
    const mu = Math.sqrt(L) - sdS * normInv(1 - pOver);
    return 1 - normCdf((Math.sqrt(T) - mu) / sdS);
  }
  const sd = Math.max(0.7, 1.25 * Math.sqrt(Math.max(L, 0.5)));
  const mu = L - sd * normInv(1 - pOver);
  return 1 - normCdf((T - mu) / sd);
}
function overAt(pOver, bookLine, target, stat) { return shiftLine(pOver, bookLine, target, stat || ''); }
// The line we judge: your typed PrizePicks line, else the pulled PrizePicks line, else DraftKings' line.
function lineOf(p) { const o = overrides[pid(p)]; return o != null ? o : p.pp ? p.pp.line : p.dk.line; }
function lineSource(p) { return overrides[pid(p)] != null ? 'your PrizePicks line' : p.pp ? 'PrizePicks line' : p.est ? `DraftKings ${p.dk.line + 0.5}+ price` : 'DraftKings line (PrizePicks is usually the same)'; }

// ---------- Edge math ----------
// Pick types that have lost to the closing line over 100+ tracked picks (see the data job): not ranked.
const weakCat = (p) => (D?.record?.weak || []).some((w) => w.cat === `${p.league}|${p.stat}|${p.pp ? 'PrizePicks' : 'DraftKings'}`);
function edgeOf(p) {
  if (p.stale) return null; // DraftKings price on ESPN is hours old: don't call it an edge
  if (p.dk?.snapLine != null) return null; // the only price is for an older line: DraftKings moved for a reason, so no pick
  if (weakCat(p)) return null;
  const line = lineOf(p);
  const fo = overAt(p.dk?.fairOver, p.dk?.line, line, p.stat);
  if (fo == null) return null;
  let side = fo >= 0.5 ? 'Over' : 'Under';
  let raw = side === 'Over' ? fo : 1 - fo;
  // Soccer props: DraftKings prices only the Over, so the fair chance is an estimate. Be conservative both ways:
  // Over uses the estimate (cut taken off), Under uses 1 minus the price's chance (no cut taken off).
  if (p.est && overrides[pid(p)] == null && p.dk?.over != null) {
    const under = 1 - impl(p.dk.over);
    side = fo >= under ? 'Over' : 'Under'; raw = side === 'Over' ? fo : under;
  }
  // A lopsided DraftKings line (over 62%) is rarely the line PrizePicks posts. Don't rank it unless the PrizePicks line is known.
  if (raw > 0.62 && !p.pp && overrides[pid(p)] == null) return null;
  // What the app has learned from its own graded picks (0 until it has enough history).
  const L = p.learn?.[side.toLowerCase()];
  const prob = Math.min(0.97, Math.max(0.03, raw + (L?.adj || 0)));
  return { side, prob, raw, learned: L || null, edge: prob - S.breakeven / 100, line };
}
function probFor(p, side) {
  const fo = overAt(p.dk?.fairOver, p.dk?.line, lineOf(p), p.stat);
  if (fo == null) return null;
  if (p.est && side === 'Under' && overrides[pid(p)] == null && p.dk?.over != null) return 1 - impl(p.dk.over);
  const adj = p.learn?.[side.toLowerCase()]?.adj || 0;
  return Math.min(0.97, Math.max(0.03, (side === 'Under' ? 1 - fo : fo) + adj));
}
// Bet size in units (1 unit = 1% of bankroll), capped at 2 units.
function units(edge) {
  if (edge == null || edge <= 0) return 0;
  if (edge < 0.02) return 0.5;
  if (edge < 0.04) return 1;
  if (edge < 0.07) return 1.5;
  return 2;
}

const hm = (t) => t ? new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '?';
function propTags(p, e) {
  const t = [];
  const line = lineOf(p);
  if (line !== p.dk.line) t.push(`<span class="tag ${Math.abs(line - p.dk.line) >= 1 ? 'good' : 'info'}">Line gap: PrizePicks ${line} vs DraftKings ${p.dk.line}</span>`);
  if (p.dk?.snapLine != null) t.push(`<span class="tag warn">DraftKings moved this line from ${p.dk.snapLine} to ${p.dk.line} after the 1 AM price, so the app doesn't make a pick on it</span>`);
  if (p.stale) t.push(`<span class="tag warn">DraftKings odds here are out of date${p.dk.updated ? ' (last update ' + new Date(p.dk.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ')' : ''}. Not ranked; check the app before betting.</span>`);
  { const h = holdOf(p); if (h != null && h > 0.08) t.push(`<span class="tag warn">High juice: DraftKings takes ${(h * 100).toFixed(1)}% here (normal is about 6-8%), so this price is less reliable</span>`); }
  if (isStrong(p)) t.push(`<span class="tag good">STRONG: at least 2 other sportsbooks also put this above ${S.breakeven}%</span>`);
  if (p.injury) t.push(`<span class="tag bad">⚠ ${esc(p.injury.status)}${p.injury.note ? ': ' + esc(p.injury.note.slice(0, 60)) : ''}${p.injury.official ? ' · Official NBA report: ' + esc(p.injury.official) : ''}</span>`);
  if (p.ppOld) t.push(`<span class="tag warn">PrizePicks had ${p.ppOld.line} at ${hm(p.ppOld.at)}, but DraftKings moved ${p.ppOld.dkThen} → ${p.dk.line} since. Check the PrizePicks line before you play it.</span>`);
  if (p.ud) t.push(`<span class="tag info">Underdog line: ${p.ud.line}</span>`);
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
  // Line shopping: the best price for this side among every book priced at the same line (sportsbooks only).
  if (p.market?.books?.length && e) {
    const key = e.side === 'Over' ? 'over' : 'under';
    const cands = p.market.books.filter((b) => b.line === e.line && b[key] != null && !/Pinnacle|Underdog|underdog|prizepicks/i.test(b.book)).map((b) => ({ book: b.book, price: b[key] }));
    if (p.dk[key] != null && p.dk.line === e.line) cands.push({ book: 'DraftKings', price: p.dk[key] });
    const dec = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
    const best = cands.sort((a, b) => dec(b.price) - dec(a.price))[0];
    if (best && cands.length >= 2) t.push(`<span class="tag info">Best ${e.side} price at ${e.line}: ${esc(best.book)} ${odds(best.price)}${cands.length > 1 ? ` (${cands.filter((c) => c !== best).map((c) => `${esc(c.book)} ${odds(c.price)}`).join(', ')})` : ''}</span>`);
  }
  if (!p.pp && overrides[pid(p)] == null && !p.stale) { const fo0 = overAt(p.dk?.fairOver, p.dk?.line, lineOf(p), p.stat); if (fo0 != null && Math.max(fo0, 1 - fo0) > 0.62) t.push('<span class="tag warn">Lopsided DraftKings odds: PrizePicks probably has a different line. Type it in to see the edge.</span>'); }
  // Research-backed cautions.
  if (/rec_yds|rush_yds/.test(p.stat) && p.dk.line < 20) t.push(`<span class="tag ${e?.side === 'Under' ? 'good' : 'warn'}">Low yardage line: unders hit more often here</span>`);
  if (p.stat === 'saves') {
    const gl = p.goalie, src = gl ? [gl.espn && `ESPN: ${gl.espn}`, gl.df && `Daily Faceoff: ${gl.df}`].filter(Boolean).join(', ') : '';
    if (!gl) t.push('<span class="tag warn">Confirm the starting goalie before betting</span>');
    else if (!gl.starter) t.push(`<span class="tag bad">Not expected to start: ${esc(gl.expected)} is (${esc(src)}). Not ranked.</span>`);
    else if (gl.conflict) t.push(`<span class="tag warn">Sources disagree on the starter (other source says ${esc(gl.conflict)}). Confirm before betting.</span>`);
    else t.push(`<span class="tag ${/confirmed/i.test(src) ? 'good' : 'warn'}">${/confirmed/i.test(src) ? 'Starting goalie' : 'Expected starter, not confirmed yet'} (${esc(src)})</span>`);
  }
  const g = gameById(p.gameId);
  if (g && (g.home.abbr === p.team || g.away.abbr === p.team)) {
    const isHome = g.home.abbr === p.team;
    if ((isHome && g.homeB2B) || (!isHome && g.awayB2B)) t.push('<span class="tag warn">Back-to-back (tired legs)</span>');
    if ((isHome && g.awayB2B) || (!isHome && g.homeB2B)) t.push('<span class="tag good">Opponent on back-to-back</span>');
    if (g.wx?.impact && /pass|rec|kick|fg|xp/.test(p.stat)) t.push(`<span class="tag ${e?.side === 'Under' ? 'good' : 'warn'}">${esc(g.wx.notes[0] || 'Bad weather')}</span>`);
    else if (g.weather && g.indoor === false && !g.roof) t.push(`<span class="tag info">${esc(g.weather.text)} ${g.weather.temp ?? ''}°</span>`);
    if (g.refInfo?.crew?.n >= 15 && Math.abs(g.refInfo.crew.vsLine) >= 3) t.push(`<span class="tag">Refs lean ${g.refInfo.crew.vsLine > 0 ? 'over' : 'under'} (${g.refInfo.crew.vsLine > 0 ? '+' : ''}${g.refInfo.crew.vsLine} pts vs total, ${g.refInfo.crew.n} games)</span>`);
    if (g.lines?.total) t.push(`<span class="tag">Game total ${g.lines.total}</span>`);
    if (g.lines?.spread != null && Math.abs(g.lines.spread) >= 10) t.push('<span class="tag warn">Possible blowout (starters may sit late)</span>');
  }
  return t.join('');
}

function bars(p) {
  if (!p.hits?.last10?.length) return '';
  const line = lineOf(p);
  const vals = [...p.hits.last10].reverse();
  const max = Math.max(...vals, line) || 1;
  return `<div class="bars" title="Last ${vals.length} games, oldest to newest. Green = over ${line}">${vals
    .map((v) => `<i class="${v > line ? 'hit' : ''}" style="height:${Math.max(6, (v / max) * 100)}%" title="${v}"><b>${v}</b></i>`).join('')}</div>`;
}

// Matchup and teammate splits: compact rows with mini bars (oldest → newest, green = over the line). Context only.
function miniBars(vals, line) {
  const v = [...vals].reverse(), max = Math.max(...v, line) || 1;
  return `<div class="mbars">${v.map((x) => `<i class="${x > line ? 'hit' : ''}" style="height:${Math.max(12, (x / max) * 100)}%"><b>${x}</b></i>`).join('')}</div>`;
}
function splitRow(label, sub, vals, line, extra) {
  if (!vals?.length) return '';
  const hit = vals.filter((x) => x > line).length, n = vals.length, avg = Math.round((vals.reduce((a, b) => a + b, 0) / n) * 10) / 10;
  const r = hit / n, cls = n >= 5 ? (r >= 0.7 ? 'green' : r <= 0.3 ? 'red' : '') : '';
  return `<div class="split"><div class="between"><b>${label}</b><div class="splitnum"><b class="${cls}">${hit}/${n}</b> <span class="small">over · avg ${avg}</span></div></div><div class="small">${sub}</div>
    ${miniBars(vals, line)}${extra ? `<div class="small">${extra}</div>` : ''}${n < 5 ? '<div class="small amber">Small sample</div>' : ''}</div>`;
}
function splitsBlock(p) {
  const line = lineOf(p);
  let h = '';
  if (p.hits?.vsOppLast?.length) {
    const yrs = [...new Set((p.hits.vsOppDates || []).filter(Boolean).map((d) => d.slice(0, 4)))].sort();
    h += splitRow(`vs ${esc(p.opp)}`, `last ${p.hits.vsOppLast.length} meeting${p.hits.vsOppLast.length > 1 ? 's' : ''}${yrs.length ? ` (${yrs[0]}${yrs.length > 1 ? '–' + yrs[yrs.length - 1] : ''})` : ''}`, p.hits.vsOppLast, line);
  }
  for (const w of p.without || []) {
    const wv = w.wo.vals || [], withV = w.w.vals || [];
    const withHit = withV.filter((x) => x > line).length;
    const use = w.wo.use != null && w.w.use != null ? ` · ${p.league === 'NHL' ? 'ice time' : 'minutes'} ${w.wo.use} without vs ${w.w.use} with` : '';
    h += splitRow(`Without ${esc(w.name)}`, `out today · last ${wv.length} games without him`, wv, line,
      withV.length ? `With him: ${withHit}/${withV.length} over, avg ${Math.round((withV.reduce((a, b) => a + b, 0) / withV.length) * 10) / 10}${use}` : '');
  }
  return h ? `<div class="splits"><div class="small" style="margin-bottom:2px">Splits at ${line} · green = over</div>${h}</div>` : '';
}

function hitGrid(p) {
  if (!p.hits) return '<div class="small" style="margin-top:6px">No game log yet.</div>';
  const line = lineOf(p);
  const vals = p.hits.last10 || [];
  // Recompute the last-10 rate if you changed the line.
  const l10 = line === p.line ? p.hits.l10 : vals.length ? vals.filter((v) => v > line).length / vals.length : null;
  const c = (x) => (x == null ? '' : x >= 0.6 ? 'green' : x <= 0.4 ? 'red' : '');
  // "1 of 5" counts next to each rate (side = over the line).
  const cnt = (list) => list.length ? `${list.filter((v) => v > line).length} of ${list.length} over` : '';
  const k20 = line === p.line && p.hits.l20 != null && p.hits.n20 ? `${Math.round(p.hits.l20 * p.hits.n20)} of ${p.hits.n20} over` : '';
  const l5 = line === p.line ? p.hits.l5 : vals.length >= 5 ? vals.slice(0, 5).filter((v) => v > line).length / 5 : null;
  return `<div class="grid3">
    <div><b class="${c(l5)}">${pct(l5)}</b><span class="small">Last 5</span><span class="small cnt">${cnt(vals.slice(0, 5))}</span></div>
    <div><b class="${c(l10)}">${pct(l10)}</b><span class="small">Last 10</span><span class="small cnt">${cnt(vals.slice(0, 10))}</span></div>
    <div><b class="${c(p.hits.l20)}">${pct(line === p.line ? p.hits.l20 : null)}</b><span class="small">Last 20</span><span class="small cnt">${k20}</span></div>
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
        <div class="small">${p.est ? `DraftKings: ${(p.ladder || []).map((r) => `${r.n}+ ${odds(r.odds)}`).join(' · ')}${p.dk.updated ? ` · changed ${ago(p.dk.updated)}` : ''}` : p.dk.over == null ? (p.alt ? `DraftKings line ${p.dk.line} (DraftKings price not available) · priced from ${p.alt.books.map((b) => `${esc(b.book)} O ${odds(b.over)} / U ${odds(b.under)}`).join(', ')}` : p.league === 'NFL' ? `DraftKings line ${p.dk.line} · DraftKings doesn't share this price with the free feed, and the app's paid pull covers passing and receiving yards only` : `DraftKings line ${p.dk.line} · odds not posted yet, so no edge until they are`) : p.dk.snapLine != null ? `DraftKings ${p.dk.snapLine} (1 AM price, line now ${p.dk.line}): Over ${odds(p.dk.over)} / Under ${odds(p.dk.under)}` : `DraftKings ${p.dk.line}: Over ${odds(p.dk.over)} / Under ${odds(p.dk.under)}${p.dk.updated ? ` · odds changed ${ago(p.dk.updated)}` : ''}`}</div>
        ${p.est ? '<div class="small"><span class="tag warn">Estimate</span> DraftKings only prices the Over on soccer props, so this chance is an estimate. Use as a lean, not a lock.</div>' : ''}
        <div class="small">${p.pp ? `<span class="green">✓ On the PrizePicks board${p.pp.at ? ' (checked ' + ago(p.pp.at) + ')' : ''}</span>` : p.ppOld ? '<span class="red">PrizePicks line may have changed</span>' : 'PrizePicks board not checked for this stat. Confirm it\'s listed.'} · Seen on DraftKings ${ago(D.updated)}</div>
      </div>
      <span class="pill ${side === 'Over' ? 'over' : 'under'}">${side === 'Over' ? 'MORE' : 'LESS'}</span>
    </div>
    ${e ? `<div class="row" style="margin-top:8px;gap:14px">
      <div><div class="big ${e.edge > 0 ? 'green' : 'red'}">${pct(e.prob, 1)}</div><div class="small">fair chance</div></div>
      <div><div class="big ${e.edge > 0 ? 'green' : 'red'}">${e.edge > 0 ? '+' : ''}${(e.edge * 100).toFixed(1)}%</div><div class="small">edge vs ${S.breakeven}%</div></div>
      ${u ? `<div><div class="big">${u}u</div><div class="small">≈ $${(u * unit$).toFixed(2)}</div></div>` : ''}
    </div>${e.learned && Math.abs(e.learned.adj) >= 0.002 ? `<div class="small" style="margin-top:4px">Market says ${pct(e.raw, 1)}. Adjusted from past results and research: ${e.learned.adj > 0 ? '+' : ''}${(e.learned.adj * 100).toFixed(1)}%${e.learned.why?.length ? ` (${esc(e.learned.why.join(', '))})` : ''}</div>` : ''}` : ''}
    ${e && e.edge > 0 && whyLine(p) ? `<div class="why" style="margin-top:6px">${esc(whyLine(p))}</div>` : ''}
    ${hitGrid(p)}
    ${bars(p)}
    ${splitsBlock(p)}
    <div class="tags">${propTags(p, e)}</div>
    <div class="row" style="margin-top:10px;justify-content:flex-end;flex-wrap:wrap">
      <button class="mini" data-sharepick="${esc(pid(p))}">📸 Share</button>
      <button class="mini" data-ppline="${esc(pid(p))}">PrizePicks line different?</button>
      <button class="mini" data-pick="${esc(pid(p))}" data-side="${side}">${inSlip ? '✓ In slip' : '+ Slip'}</button>
      <button class="mini" data-log='${esc(JSON.stringify({ league: p.league, kind: p.statLabel, desc: `${p.player} ${side === 'Over' ? 'More' : 'Less'} ${e ? e.line : p.dk.line} ${p.statLabel}`, edge: e ? +(e.edge * 100).toFixed(1) : '', ref: JSON.stringify({ t: 'P', k: `${p.league}|${p.athleteId}|${p.stat}`, stat: p.stat, side, line: e ? e.line : p.dk.line, prob: +(probFor(p, side) ?? 0).toFixed(3) || null, start: gameById(p.gameId)?.start || null }) }))}'>+ My Bets</button>
    </div>
  </div>`;
}

const gameById = (id) => (id ? D?.games?.find((g) => g.id === id) : null);
// When there are no picks, say why for each sport: no games today, lines up but not priced yet, or nothing posted yet.
// No edge picks: warning on top, then every available prop anyway (priced ones closest to an edge first,
// then lines that are posted without prices), so the page is never empty.
function fallbackList(n = 40) {
  const all = starters((D.props || []).filter(inLeague).filter((p) => !p.live));
  const priced = all.filter((p) => edgeOf(p)).sort((a, b) => edgeOf(b).edge - edgeOf(a).edge);
  const rest = all.filter((p) => !edgeOf(p)).sort((a, b) => (b.importance || 0) - (a.importance || 0));
  const list = [...priced, ...rest].slice(0, n);
  return list.length ? `<h3 style="margin-top:12px">All props${priced.length ? ' (closest to an edge first)' : ''}</h3><div class="small" style="margin:0 2px 6px">None of these beat your ${S.breakeven}% PrizePicks break-even, so they're not recommended. The side the app leans is outlined in yellow.</div>` + rows(list, { showGame: true }) : '';
}
function noPicksMsg() {
  const out = [];
  const day = (t) => new Date(t).toLocaleDateString([], { weekday: 'short' }) + ' ' + hm(t);
  const today = new Date().toDateString();
  for (const lg of ['NBA', 'NFL', 'NHL', 'EPL', 'LALIGA', 'UCL']) {
    if (!inLeague({ league: lg })) continue;
    const gs = (D.games || []).filter((g) => g.league === lg && g.state === 'pre').sort((a, b) => new Date(a.start) - new Date(b.start));
    if (!gs.length) continue;
    const name = { EPL: 'Premier League', LALIGA: 'La Liga', UCL: 'Champions League' }[lg] || lg;
    const ps = (D.props || []).filter((p) => p.league === lg);
    const priced = ps.filter((p) => p.dk?.over != null || p.alt);
    const next = gs[0], isToday = new Date(next.start).toDateString() === today;
    if (priced.length) continue;
    if (ps.length && lg === 'NFL') out.push(`<b>NFL:</b> lines are up for ${new Set(ps.map((p) => p.athleteId)).size} players. DraftKings doesn't share NFL prop prices with the free ESPN feed${(D.games || []).some((x) => x.pricedStats) ? `, so the app gets them for each game about 4 hours before kickoff (passing, rushing and receiving yards and catches). The first games start ${day(next.start)}, so picks show up around ${hm(new Date(next.start).getTime() - 4 * 3600e3)}.` : `. On game day the app prices passing and receiving yards from FanDuel, Caesars, BetMGM and Hard Rock when it pulls PrizePicks lines (from ${hm(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate(), 9))} on game day). Next game ${day(next.start)}.`}`);
    else if (ps.length) out.push(`<b>${name}:</b> lines are up for ${new Set(ps.map((p) => p.athleteId)).size} players (next game ${day(next.start)}), but DraftKings hasn't added the prices yet. Picks show up as soon as it does.`);
    else if (!SOCCER.has(lg) && !COLLEGE.has(lg)) out.push(`<b>${name}:</b> ${isToday ? 'games today' : 'no games today'}, next game ${day(next.start)}. DraftKings hasn't posted player props for it yet. They usually go up the morning of game day.`);
  }
  return `<div class="warncard"><b>⚠ No good picks right now</b><div class="small">Nothing beats your ${S.breakeven}% PrizePicks break-even yet, so be careful betting anything below.</div>${out.length ? `<ul class="tiplist">${out.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}<div class="small">The app checks for new lines every 5 minutes, so props show up here within minutes of being posted.</div></div>`;
}

// ---------- Game factors: weather and referees (context for the total; not part of the ranking) ----------
function wxLine(g) {
  const w = g.wx; if (!w) return '';
  return `${w.temp}°F · wind ${w.wind} mph (gusts ${Math.round(w.gust)})${w.rainChance >= 30 ? ` · ${w.rainChance}% rain` : ''}${w.snow > 0 ? ` · ${w.snow}" snow` : ''}`;
}
function factorsCard(g) {
  const parts = [];
  if (g.wx) parts.push(`<div><b>Weather at kickoff</b> <span class="small">(forecast)</span><div class="small">${wxLine(g)}</div>${(g.wx.notes || []).map((n) => `<span class="tag ${g.wx.impact ? 'warn' : ''}">${esc(n)}</span>`).join(' ')}</div>`);
  const R = g.refInfo;
  if (R) {
    const c = R.crew;
    const lean = c && c.n >= 15 ? (c.vsLine >= 3 ? 'over' : c.vsLine <= -3 ? 'under' : null) : null;
    const rows = R.refs.map((r) => `<div class="small">${esc(r.name)}: overs ${r.over}-${r.under} vs the closing total, avg ${r.vsLine >= 0 ? '+' : ''}${r.vsLine} pts${r.fouls != null && R.leagueFouls ? ` · ${r.fouls} fouls/game (league ${R.leagueFouls})` : ''} (${r.n} games)</div>`).join('');
    parts.push(`<div style="margin-top:${g.wx ? 10 : 0}px"><b>${g.league === 'NFL' ? 'Referee' : 'Referees'}</b> <span class="small">${esc(R.names.join(', '))}</span>${rows}${c ? `<div style="margin-top:4px"><span class="tag ${lean ? 'warn' : ''}">${g.refs.length > 1 ? 'This crew' : 'This ref'} this season: overs ${c.over}-${c.under}, ${c.vsLine >= 0 ? '+' : ''}${c.vsLine} pts vs the total (${c.n} games)${lean ? ` · leans ${lean}` : c.n < 15 ? ' · small sample' : ' · no real lean'}</span></div>` : ''}</div>`);
  }
  if (!parts.length) return '';
  return `<div class="card">${parts.join('')}<div class="small" style="margin-top:6px">Context for the game total. Not used in the pick ranking.</div></div>`;
}

// ---------- Correlated picks ----------
function jointHits(a, ea, b, eb) {
  const A = a.hits, B = b.hits;
  if (!A?.ids || !B?.ids) return null;
  const vb = new Map(B.ids.map((id, i) => [id, B.vals[i]]));
  const hit = (v, e) => (e.side === 'Over' ? v > e.line : v < e.line);
  let n = 0, both = 0, ha = 0, hb = 0;
  A.ids.forEach((id, i) => {
    if (!vb.has(id)) return;
    const x = hit(A.vals[i], ea), y = hit(vb.get(id), eb);
    n++; if (x) ha++; if (y) hb++; if (x && y) both++;
  });
  return n ? { n, both, expected: Math.round(((ha / n) * (hb / n) * n) * 10) / 10 } : null;
}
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
      else if (a.league === 'NFL' && ea.side === 'Under' && eb.side === 'Under' && g?.wx?.impact && has(a, b, ['pass_yds', 'pass_cmp', 'rec_yds', 'rec'], ['pass_yds', 'pass_cmp', 'rec_yds', 'rec', 'rush_rec_yds']))
        why = `Bad weather (${g.wx.notes[0]}): passing and receiving unders pair well.`;
      if (!why) continue;
      // Check the idea against real games: how often did both hit together, vs what you'd expect if unrelated?
      const jt = jointHits(a, ea, b, eb);
      if (!jt || jt.n < 5 || jt.both < jt.expected) continue; // not enough shared games, or the data doesn't back it
      out.push({ a, b, why, j: jt, score: ea.edge + eb.edge + Math.min(0.05, (jt.both - jt.expected) / jt.n) });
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
    <div style="display:flex;justify-content:space-between;margin-top:8px"><button class="mini" id="shareSlip">📸 Share slip</button><button class="mini" id="clearSlip">Clear slip</button></div></div>`;
  return h;
}

// ---------- Categories ----------
const CATS = [
  ['Points', ['pts', 'goals']], ['Rebounds', ['reb']], ['Assists', ['ast']], ['Threes', ['threes']],
  ['Combos', ['pra', 'pr', 'pa', 'ra']], ['Defense', ['stl', 'blk', 'stocks', 'tov', 'tackles', 'solo_tkl', 'sacks']],
  ['Passing', ['pass_yds', 'pass_td', 'pass_att', 'pass_cmp', 'ints', 'pass_rush_yds']], ['Rushing', ['rush_yds', 'rush_att', 'rush_rec_yds']],
  ['Receiving', ['rec_yds', 'rec']], ['Shots', ['sog', 'hits', 'nhl_blk']], ['Goalie', ['saves']], ['Power play', ['ppp']], ['Kicking', ['kick_pts', 'xp', 'fg']],
];
const catOf = (stat) => (CATS.find(([, s]) => s.includes(stat)) || ['Other'])[0];
let bestCat = 'All';
let openProps = new Set(); // expanded rows
let gameSection = 'players';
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
  const prob = p.stale || p.dk?.snapLine != null ? null : probFor(p, side);
  const on = slipSide(pid(p));
  const sel = on === side || (on === 'auto' && e?.side === side);
  const best = e && e.side === side && e.edge > 0;
  const lean = e && e.side === side && e.edge <= 0 && prob != null && prob > 0.5;
  return `<button class="ob ${sel ? 'sel' : ''} ${best ? 'best' : lean ? 'lean' : ''}" data-pick="${esc(pid(p))}" data-side="${side}" data-k="${esc(pid(p))}|${side}"><small>${side === 'Over' ? 'More' : 'Less'}</small><b>${prob == null ? '–' : pct(prob)}</b></button>`;
}
// "Why this pick": the main reasons in plain words, most important first (injury and weather news lead).
function whyLine(p) {
  const e = edgeOf(p); if (!e) return '';
  const over = e.side === 'Over', parts = [];
  const g = gameById(p.gameId);
  const st = p.injury?.status || '';
  if (/questionable|day-to-day|game.time|gtd/i.test(st)) parts.push(`⚠ ${st}: may sit or play limited${over ? ' (counted against More)' : ''}`);
  else if (/probable/i.test(st)) parts.push(`${st}, expected to play`);
  if (g?.wx?.impact && /pass|rec|kick|fg|xp/.test(p.stat)) parts.push(`${g.wx.notes?.[0] || 'Bad weather'}: ${over ? 'hurts' : 'helps'} this pick`);
  const w = (p.without || []).find((x) => x.wo.n >= 3 && (over ? x.wo.avg > x.w.avg * 1.1 : x.wo.avg < x.w.avg * 0.9)); if (w) parts.push(`${w.name} out (avg ${w.wo.avg} without him vs ${w.w.avg} with)`);
  const vals = p.hits?.last10 || [];
  if (vals.length >= 5) { const k = vals.filter((v) => (over ? v > e.line : v < e.line)).length; if (k / vals.length >= 0.6) parts.push(`${over ? 'over' : 'under'} in ${k} of last ${vals.length}`); }
  const v = p.hits; if (v?.vsOppN >= 3) { const k = over ? v.vsOppHit : v.vsOppN - v.vsOppHit; if (k / v.vsOppN >= 0.67) parts.push(`${k}/${v.vsOppN} vs ${p.opp}`); }
  if (p.dk.openLine != null && p.dk.openLine !== p.dk.line && (p.dk.line > p.dk.openLine) === over) parts.push(`DK line moved ${p.dk.openLine} → ${p.dk.line}`);
  if (p.market?.books?.length >= 2) {
    const ok = p.market.books.filter((b) => (over ? b.fair : 1 - b.fair) >= S.breakeven / 100).length;
    if (ok === p.market.books.length) parts.push(`${ok} other books agree`);
  }
  if (p.est) parts.push('estimate (one-way price)');
  if (e.learned && Math.abs(e.learned.adj) >= 0.005) parts.push(`past results ${e.learned.adj > 0 ? '+' : ''}${(e.learned.adj * 100).toFixed(1)}%`);
  // Always say something: the price itself is the main reason.
  if (!parts.length || (parts.length === 1 && /^⚠/.test(parts[0]))) parts.push(`DraftKings prices it ${pct(e.raw)}${e.edge > 0 ? `, above the ${S.breakeven}% break-even` : ''}`);
  return parts.slice(0, 4).join(' · ');
}
// "Getting smarter": what the app has learned from grading its own picks.
function learnCard() {
  const L = D.learn; if (!L) return '';
  const pc = (x) => (x == null ? '–' : (x * 100).toFixed(0) + '%');
  const need = Math.max(0, L.minGraded - L.graded);
  const bar = Math.min(100, Math.round((L.graded / L.minGraded) * 100));
  let h = `<h3>Getting smarter</h3><div class="card learn">`;
  h += `<div class="small">Every pick the app makes is saved with the reasons behind it, graded after the game, and checked against the closing line. Once a day it re-learns from the results: it checks whether its chances are honest (are 55% picks really winning 55%?) and which reasons actually win, then adjusts its chances a little. Injury and weather start from published research, not from zero. It shrinks small samples toward the research or "no effect", caps each change at 3 points, and replays recent days (learning only from the days before each one) to prove it helps. Anything that doesn't help switches itself off.</div>`;
  h += `<div class="between" style="margin-top:10px"><b>${L.graded} graded picks</b><span class="tag ${L.active ? 'good' : ''}">${L.active ? 'Learning on' : need ? `On at ${L.minGraded}` : 'Paused'}</span></div>`;
  if (L.withSignals != null && L.withSignals < L.graded) h += `<div class="small">${L.graded - L.withSignals} older picks were graded before reasons were saved, so they only check whether the chances are honest. ${L.withSignals} have full reasons.</div>`;
  if (need) h += `<div class="meter2" style="margin-top:6px"><i class="pub" style="width:${bar}%"></i></div><div class="small">${need} more graded picks until it starts adjusting. Until then it shows plain market chances and just keeps score.</div>`;
  else if (!L.active && L.offReason) h += `<div class="small">Paused: ${esc(L.offReason)}. It keeps learning and re-checks every day.</div>`;
  if (L.check?.cal) h += `<div class="small" style="margin-top:4px">Replay test, ${L.check.days} days, ${L.check.tested} picks it hadn't seen: picks it keeps won <b class="green">${pc(L.check.cal.keptWin)}</b> (${L.check.cal.kept}), picks it sets aside won <b class="red">${pc(L.check.cal.droppedWin)}</b> (${L.check.cal.dropped}).${L.calOn ? '' : ' Not a big enough gap yet, so it stays off.'}</div>`;
  else if (L.check) h += `<div class="small" style="margin-top:4px">Accuracy test on the newest ${L.check.tested} picks (lower is better): market ${L.check.brierMarket} · learned ${L.check.brierLearned}</div>`;
  if (L.sinceOn?.kept?.n) h += `<div class="small" style="margin-top:4px">Since it switched on: recommended picks ${L.sinceOn.kept.w}-${L.sinceOn.kept.n - L.sinceOn.kept.w} (${pc(L.sinceOn.kept.winPct)})${L.sinceOn.setAside.n ? ` · set aside ${L.sinceOn.setAside.w}-${L.sinceOn.setAside.n - L.sinceOn.setAside.w} (${pc(L.sinceOn.setAside.winPct)})` : ''}</div>`;
  if (L.calOn && !L.sigOn && L.sigOffReason) h += `<div class="small" style="margin-top:4px">Reason weights: ${esc(L.sigOffReason)}.</div>`;
  if (L.buckets?.length) h += `<div class="small" style="margin-top:10px"><b style="color:var(--text)">Are the chances honest?</b></div><table><tr><th>App said</th><th class="num">Picks</th><th class="num">Avg said</th><th class="num">Actually hit</th></tr>${L.buckets.map((b) => `<tr><td>${esc(b.range)}</td><td class="num">${b.n}</td><td class="num">${pc(b.said)}</td><td class="num ${b.n >= 30 ? (b.hit >= b.said - 0.02 ? 'green' : 'red') : ''}">${pc(b.hit)}</td></tr>`).join('')}</table>`;
  const sig = (L.signals || []).filter((s) => s.n >= 10 || s.prior != null);
  if (sig.length) h += `<div class="small" style="margin-top:10px"><b style="color:var(--text)">What's working</b> (weight = points it adds or takes off a pick's chance)</div><table><tr><th>Signal</th><th class="num">Picks</th><th class="num">Won</th><th class="num">CLV</th><th class="num">Weight</th></tr>${sig.map((s) => `<tr><td>${esc(s.label)}</td><td class="num">${s.n}</td><td class="num">${pc(s.winPct)}</td><td class="num ${s.clv == null ? '' : s.clv > 0 ? 'green' : 'red'}">${s.clv == null ? '–' : (s.clv > 0 ? '+' : '') + (s.clv * 100).toFixed(1)}</td><td class="num ${s.weight > 0 ? 'green' : s.weight < 0 ? 'red' : ''}">${s.weight == null ? (s.n < L.minSignal ? 'too few' : '0') : (s.weight > 0 ? '+' : '') + (s.weight * 100).toFixed(1) + (s.prior != null && s.n < L.minSignal ? ' (research)' : '')}</td></tr>`).join('')}</table>`;
  if (L.active && L.propsAdjusted) h += `<div class="small" style="margin-top:6px">${L.propsAdjusted} of today's props have a learned adjustment. Tap a pick to see it.</div>`;
  return h + '</div>';
}
function propRow(p, { showGame = false, statFirst = false, why = false } = {}) {
  const e = edgeOf(p);
  const id = pid(p);
  const open = openProps.has(id);
  const g = showGame ? gameById(p.gameId) : null;
  const l10 = p.hits?.last10?.length ? p.hits.last10.filter((v) => v > lineOf(p)).length + '/' + p.hits.last10.length : '–';
  return `<div class="prow ${open ? 'open' : ''} ${id === topPickId() ? 'toprow' : ''}" data-open="${esc(id)}">
    ${statFirst ? '' : headshot(p)}
    <div class="pmain">
      <div class="pname">${statFirst ? `${esc(p.statLabel)} ${e ? e.line : p.dk.line}` : esc(p.player)}${p.injury ? ' <span class="red">⚠</span>' : ''}</div>
      <div class="small">${statFirst ? (p.dk.over == null ? (p.alt ? `${esc(p.alt.book)} O ${odds(p.alt.over)} / U ${odds(p.alt.under)}` : p.league === 'NFL' ? `${p.live ? 'Live' : 'Line'} ${p.dk.line} · DraftKings keeps NFL prices off the free feed` : `Line ${p.dk.line} · DraftKings odds not posted yet`) : p.dk.snapLine != null ? `DK at ${p.dk.snapLine}: O ${odds(p.dk.over)} / U ${odds(p.dk.under)} (now ${p.dk.line})` : `DK O ${odds(p.dk.over)} / U ${odds(p.dk.under)}`) : `<b class="statln">${esc(p.statLabel)} ${e ? e.line : p.dk.line}</b>`}${g ? ` · ${esc(g.away.abbr)} @ ${esc(g.home.abbr)}` : p.team ? ` · ${esc(p.team)}` : ''} · L10 ${l10}</div>
      <div class="small">${e && !p.stale ? `<span class="tag ${e.edge > 0 ? 'good' : 'warn'}" style="font-size:10px">${e.edge > 0 ? 'Pick' : 'Lean'} ${e.side === 'Over' ? 'MORE' : 'LESS'} ${pct(e.prob)}</span> ` : ''}${edgeBadge(e, p)}${isStrong(p) ? ' <span class="tag good strong" style="font-size:10px">STRONG</span>' : ''}${flameTag(p)}${!e ? statsLeanTag(p) : ''}${p.alt ? ` <span class="tag info" style="font-size:10px">${esc(p.alt.books.map((b) => b.book).join(' + '))} price</span>` : ''}${p.pp ? ' <span class="tag good" style="font-size:10px">PP ✓</span>' : ''}</div>
      ${why && whyLine(p) ? `<div class="why">${esc(whyLine(p))}</div>` : ''}
      ${trackerHtml(p)}
    </div>
    <div class="obtns">${pickBtn(p, 'Over', e)}${pickBtn(p, 'Under', e)}</div>
    ${statFirst ? '' : starBtn(p)}
  </div>${open ? `<div class="pexpand">${propCard(p)}</div>` : ''}`;
}
const rows = (list, opts) => [...list].sort((x, y) => isFav(y) - isFav(x)).map((p) => propRow(p, opts)).join('');
// Only bets you can still place: game not started (except on Live), player not ruled out.
const available = (p) => { const g = gameById(p.gameId); if (!g || g.state === 'post') return false; if (!p.live && g.state !== 'pre') return false; if (p.goalie && !p.goalie.starter) return false; return !(p.injury && /^out$|doubtful|suspen|injured reserve/i.test(p.injury.status || '')); };
const ago = (iso) => { if (!iso) return ''; const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} d ago`; };
const starters = (list) => (S.bench ? list : list.filter((p) => p.role !== 'bench')).filter(available);
// DraftKings' cut on this prop (over + under implied chances minus 100%).
const holdOf = (p) => (p.dk?.over == null || p.dk?.under == null ? null : impl(p.dk.over) + impl(p.dk.under) - 1);
// How much to trust an edge: more books priced = more trust; other books disagreeing or a high cut = less.
function confOf(p) {
  const e = edgeOf(p); if (!e) return 0;
  const bks = p.market?.books || [];
  const agree = bks.filter((b) => (e.side === 'Over' ? b.fair : 1 - b.fair) >= S.breakeven / 100).length;
  let c = bks.length ? 1 + 0.05 * Math.min(bks.length, 4) : 0.85;
  if (p.est) c *= 0.5;
  if (bks.length && agree < bks.length / 2) c *= 0.6;
  const h = holdOf(p); if (h != null && h > 0.08) c *= 0.85;
  return c;
}
const isStrong = (p) => { const e = edgeOf(p); if (!e || e.edge <= 0 || p.est) return false; return (p.market?.books || []).filter((b) => (e.side === 'Over' ? b.fair : 1 - b.fair) >= S.breakeven / 100).length >= 2; };
// Ranked by edge times confidence, so a thin edge that several books back beats a bigger one only DraftKings shows.
const byEdge = (list) => list.filter((p) => edgeOf(p)).map((p) => [p, edgeOf(p).edge * (edgeOf(p).edge > 0 ? confOf(p) : 1)]).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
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
  if (SOCCER.has(g.league)) return `<div class="small">3-way: ${esc(g.home.abbr)} ${odds(g.lines.homeML)} · Draw ${odds(g.lines.drawML)} · ${esc(g.away.abbr)} ${odds(g.lines.awayML)} · Goals ${g.lines.total ?? '–'}${g.lines.overOdds != null ? ` (O ${odds(g.lines.overOdds)} / U ${odds(g.lines.underOdds)})` : ''}</div>`;
  return `<div class="small">${esc(g.lines.details || '')} · Total ${g.lines.total ?? '–'} · ML ${esc(g.away.abbr)} ${odds(g.lines.awayML)} / ${esc(g.home.abbr)} ${odds(g.lines.homeML)}${mv}</div>`;
}
const when = (g) => new Date(g.start).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const dayLabel = (d) => { const x = new Date(d); const t = new Date(); const diff = Math.round((new Date(x.toDateString()) - new Date(t.toDateString())) / 864e5); return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : x.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }); };


// =================== Odds tools: +EV, arbitrage, odds screen, pick'em ===================
const BOOKS = { draftkings: 'DraftKings', fanduel: 'FanDuel', betmgm: 'BetMGM', williamhill_us: 'Caesars', espnbet: 'theScore', betrivers: 'BetRivers', fanatics: 'Fanatics', hardrockbet: 'Hard Rock', bet365: 'bet365', pinnacle: 'Pinnacle' };
const BOOK_COLOR = { draftkings: '#53d337', fanduel: '#9aa0a6', betmgm: '#c9a85c', williamhill_us: '#0f8a5f', espnbet: '#ff6b00', betrivers: '#7a7a80', fanatics: '#e31837', hardrockbet: '#6c3cff', bet365: '#127a4a', pinnacle: '#f05a28' };
// Books you can't bet at (BetRivers, theScore) still feed the fair price but are never shown as places to bet unless you tick them in Settings.
const NOT_MINE = ['pinnacle', 'betrivers', 'espnbet'];
if (S.books && !S.booksV2) { S.books = S.books.filter((b) => !NOT_MINE.includes(b)); S.booksV2 = 1; }
const myBooks = () => (S.books && S.books.length ? S.books : Object.keys(BOOKS).filter((b) => !NOT_MINE.includes(b)));
const bookChip = (b) => `<span class="bk"><i style="background:${BOOK_COLOR[b] || '#888'}"></i>${esc(BOOKS[b] || b)}</span>`;
const decOdds = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
let oddsSec = '+EV', oddsKind = 'All', minEv = 1;
const freshness = (iso) => iso ? `Prices from ${new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} (${ago(iso)})` : 'No prices pulled yet today';
const betName = (x) => x.side === 'Draw' ? `${x.game} draw` : x.kind === 'prop' ? `${x.player} ${x.side} ${x.point} ${x.market}` : x.market === 'Total' ? `${x.game} ${x.side} ${x.point}` : x.market === 'Spread' ? `${teamShort(x.side)} ${x.side === x.sides[0] ? (x.point > 0 ? '+' : '') + x.point : (-x.point > 0 ? '+' : '') + (-x.point)}` : `${teamShort(x.side)} moneyline`;
const teamShort = (name) => { const g = (D.games || []).find((g0) => g0.home.name === name || g0.away.name === name); return g ? (g.home.name === name ? g.home.abbr : g.away.abbr) : name; };

function evCard(x) {
  const unit$ = (S.bankroll || 0);
  const stake = Math.max(0, Math.round(x.kelly * unit$ * 100) / 100);
  const desc = betName(x);
  const ref = x.kind === 'prop'
    ? { t: 'P', k: x.athleteId ? `${x.league}|${x.athleteId}|${(D.props || []).find((p) => p.athleteId === x.athleteId && p.statLabel === x.market)?.stat || ''}` : null, stat: (D.props || []).find((p) => p.athleteId === x.athleteId && p.statLabel === x.market)?.stat || null, side: x.side, line: x.point, price: x.price, prob: x.fairP, start: x.start }
    : { t: 'G', gameId: x.gameId, market: x.market, i: x.sides.indexOf(x.side), point: x.point, price: x.price, prob: x.fairP, start: x.start };
  const log = { book: BOOKS[x.book] || 'Other', league: x.league, kind: x.kind === 'prop' ? x.market : x.market, desc: `${desc} ${odds(x.price)}`, stake: stake || '', toWin: stake ? (stake * decOdds(x.price)).toFixed(2) : '', edge: (x.ev * 100).toFixed(1), ref: JSON.stringify(ref) };
  return `<div class="evc">
    <div class="evtop"><span class="lgb">${esc(x.league)}</span><span class="small">${esc(x.game)} · ${when({ start: x.start })}</span><span class="evpct ${x.ev >= 0.03 ? 'hi' : ''}">+${(x.ev * 100).toFixed(1)}% EV</span></div>
    <div class="evmain">
      <div style="min-width:0"><div class="name">${esc(desc)}</div><div class="small">${bookChip(x.book)} · fair ${odds(x.fairOdds)} (${pct(x.fairP, 1)}) from ${esc(x.fairSrc)}</div></div>
      <div class="ob static big1"><small>${esc(BOOKS[x.book] || x.book)}</small><b>${odds(x.price)}</b></div>
    </div>
    <div class="evbot"><span class="small">${stake ? `Quarter-Kelly: $${stake.toFixed(2)} (${pct(x.kelly, 1)} of bankroll)` : ''}</span><button class="mini" data-log='${esc(JSON.stringify(log))}'>+ Track</button></div>
  </div>`;
}
function arbCard(a) {
  const total = 100;
  const leg = (l, side) => `<div class="arbleg">${bookChip(l.book)}<span class="name">${esc(side)}</span><span class="ob static"><b>${odds(l.price)}</b></span><span class="small">bet $${(l.stake * total).toFixed(2)}</span></div>`;
  const nameA = a.kind === 'prop' ? `${a.player} Over ${a.point}` : betName({ ...a, side: a.sides[0] });
  const nameB = a.kind === 'prop' ? `${a.player} Under ${a.point}` : betName({ ...a, side: a.sides[1] });
  return `<div class="evc">
    <div class="evtop"><span class="lgb">${esc(a.league)}</span><span class="small">${esc(a.game)} · ${esc(a.market)}</span><span class="evpct hi">+${(a.profit * 100).toFixed(2)}%</span></div>
    ${leg(a.a, nameA)}${leg(a.b, nameB)}${a.c ? leg(a.c, 'Draw') : ''}
    <div class="small" style="margin-top:6px">Bet both sides as shown ($${total} total) and you get back about $${(total * (1 + a.profit)).toFixed(2)} whichever side wins. Arbs close fast: confirm both prices first.</div>
  </div>`;
}
function screenFor(gameId, label, league) {
  const ms = (D.odds?.screen || []).filter((m) => (gameId ? m.gameId === gameId : m.game === label));
  if (!ms.length) return '';
  const mainOf = (mk) => ms.filter((m) => m.market === mk).sort((x, y) => y.books - x.books)[0];
  const ml = mainOf('Moneyline'), sp = mainOf('Spread'), tot = mainOf('Total');
  const books = myBooks().filter((b) => [ml, sp, tot].some((m) => m?.prices?.some((p) => p.book === b)));
  const price = (m, b, side) => { const p = m?.prices?.find((x) => x.book === b); return p ? p[side] : null; };
  const bestOf = (m, side) => { const v = books.map((b) => price(m, b, side)).filter((x) => x != null); return v.length ? Math.max(...v.map(decOdds)) : null; };
  const cell = (m, b, side) => { const v = price(m, b, side); return `<td class="num ${v != null && decOdds(v) === bestOf(m, side) ? 'bestp' : ''}">${v == null ? '–' : odds(v)}</td>`; };
  const g = gameById(gameId);
  const A = g ? g.away.abbr : 'Away', H = g ? g.home.abbr : 'Home';
  // High cut (over 6% on a game line) means that book's price is a weaker signal and rarely the best bet.
  const juicy = [];
  for (const [m, nm] of [[ml, 'moneyline'], [sp, 'spread'], [tot, 'total']]) for (const b of books) {
    const p = m?.prices?.find((x) => x.book === b); if (!p || p.a == null || p.b == null || (m.sides?.length === 3)) continue;
    const hld = impl(p.a) + impl(p.b) - 1; if (hld > 0.06) juicy.push(`${BOOKS[b] || b} ${nm} ${(hld * 100).toFixed(1)}%`);
  }
  return `<div class="card screen"><div class="small" style="margin-bottom:6px">${esc(label)} · best price in green${[ml, sp, tot].some((m) => m?.moved) ? '<br><span class="amber">DraftKings shows its current price. The other books were priced earlier today and the line has moved since, so no fair price or +EV is shown for the moved lines.</span>' : ''}</div><div class="scroller"><table>
    <tr><th>Book</th><th class="num">${A} ML</th><th class="num">${H} ML</th>${ml?.sides?.length === 3 ? '<th class="num">Draw</th>' : ''}${sp ? `<th class="num">${A} ${sp.point > 0 ? '+' : ''}${sp.point}</th><th class="num">${H} ${-sp.point > 0 ? '+' : ''}${-sp.point}</th>` : ''}${tot ? `<th class="num">O ${tot.point}</th><th class="num">U ${tot.point}</th>` : ''}</tr>
    ${books.map((b) => `<tr><td>${bookChip(b)}</td>${cell(ml, b, 'a')}${cell(ml, b, 'b')}${ml?.sides?.length === 3 ? cell(ml, b, 'c') : ''}${sp ? cell(sp, b, 'a') + cell(sp, b, 'b') : ''}${tot ? cell(tot, b, 'a') + cell(tot, b, 'b') : ''}</tr>`).join('')}
    ${ml?.fairA != null ? `<tr class="fairrow"><td>Fair (${esc(ml.fairSrc || '')})</td><td class="num">${odds(toAmer(ml.fairA))}</td><td class="num">${odds(toAmer(ml.fairB ?? 1 - ml.fairA))}</td>${ml.sides?.length === 3 ? `<td class="num">${odds(toAmer(ml.fairC))}</td>` : ''}${sp ? `<td class="num">${sp.fairA != null ? odds(toAmer(sp.fairA)) : '–'}</td><td class="num">${sp.fairA != null ? odds(toAmer(1 - sp.fairA)) : '–'}</td>` : ''}${tot ? `<td class="num">${tot.fairA != null ? odds(toAmer(tot.fairA)) : '–'}</td><td class="num">${tot.fairA != null ? odds(toAmer(1 - tot.fairA)) : '–'}</td>` : ''}</tr>` : ''}
  </table></div>${juicy.length ? `<div class="small amber" style="margin-top:6px">High juice (over 6%): ${esc(juicy.slice(0, 4).join(', '))}. Prices with a big cut are less reliable.</div>` : ''}</div>`;
}
const toAmer = (p) => (p == null || p <= 0 || p >= 1 ? null : p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100));

// ---------- NFL key numbers and teasers ----------
// About 15% of NFL games end by exactly 3 points and 9% by exactly 7, so a half point across 3 or 7 is worth a lot.
function keyNumberNote(g) {
  if (g.league !== 'NFL') return '';
  const ms = (D.odds?.screen || []).filter((m) => m.gameId === g.id && m.market === 'Spread');
  if (!ms.length) return '';
  const most = [...ms].sort((a, b) => b.books - a.books)[0];
  const dk = ms.find((m) => m.prices?.some((x) => x.book === 'draftkings'));
  if (!dk || dk.point === most.point) return '';
  const lo = Math.min(Math.abs(dk.point), Math.abs(most.point)), hi = Math.max(Math.abs(dk.point), Math.abs(most.point));
  const key = [3, 7].find((k) => lo < k && hi > k) ?? [3, 7].find((k) => (lo === k || hi === k) && lo !== hi);
  if (!key) return '';
  const team = (pt) => `${g.away.abbr} ${pt > 0 ? '+' : ''}${pt}`;
  return `<div class="card"><b>Key number ${key}</b><div class="small" style="margin-top:4px">DraftKings has ${team(dk.point)}, most books have ${team(most.point)}. That half point crosses ${key}, one of the most common NFL margins, so the better number is worth more than it looks. Shop it.</div></div>`;
}
// Wong teaser legs: 6-point, two-team teasers that move a line through both 3 and 7
// (favorites -7.5 to -8.5 down to -1.5/-2.5, underdogs +1.5 to +2.5 up to +7.5/+8.5), best when the total is 49 or less.
function teaserLegs() {
  const out = [];
  for (const g of (D.games || []).filter((x) => x.league === 'NFL' && x.state === 'pre' && x.lines?.spread != null)) {
    const total = g.lines.total;
    for (const side of ['away', 'home']) {
      const sp = side === 'home' ? g.lines.spread : -g.lines.spread;
      const ok = (sp <= -7.5 && sp >= -8.5) || (sp >= 1.5 && sp <= 2.5);
      if (!ok) continue;
      out.push({ g, side, team: g[side], sp, to: sp + 6, total, road: side === 'away', good: total != null && total <= 49 });
    }
  }
  return out.sort((a, b) => (b.good - a.good) || (b.road - a.road));
}
function viewTeasers() {
  const legs = teaserLegs();
  let h = `<div class="note">A 6-point teaser moves each leg's spread 6 points in your favor. It only pays off long-term when the move goes through both 3 and 7 (the most common NFL margins), and when the game total is 49 or lower. Two-team teasers need to be priced -120 or better to be worth it; at worse prices, skip them.</div>`;
  h += legs.map((l) => `<div class="card"><div class="between"><div><b>${esc(l.team.name)} ${l.sp > 0 ? '+' : ''}${l.sp} → ${l.to > 0 ? '+' : ''}${l.to}</b><div class="small">${esc(l.g.away.abbr)} @ ${esc(l.g.home.abbr)} · ${when(l.g)} · total ${l.total ?? '–'}</div></div><div>${l.good ? '<span class="tag good">Total ≤ 49</span>' : '<span class="tag warn">High total</span>'} ${l.road ? '<span class="tag">Road team</span>' : ''}</div></div></div>`).join('')
    || '<div class="empty">No teaser legs this week. They show up once NFL lines sit between 1.5 and 2.5 or 7.5 and 8.5.</div>';
  return h;
}

function viewOdds() {
  const O = D.odds || {};
  const mine = new Set(myBooks());
  const kindOk = (x) => oddsKind === 'All' || (oddsKind === 'Game lines' ? x.kind === 'game' : x.kind === 'prop');
  const notStarted = (x) => new Date(x.start) > Date.now();
  const hasNfl = (D.games || []).some((g) => g.league === 'NFL' && g.state === 'pre') && (S.league === 'ALL' || S.league === 'NFL');
  let h = seg('osec', [['+EV', '+EV bets'], ['Arbs', 'Arbitrage'], ['Screen', 'Odds screen'], ['Pickem', "Pick'em"], ...(hasNfl ? [['Teasers', 'NFL teasers']] : [])], oddsSec);
  if (oddsSec === 'Teasers') return h + viewTeasers();
  h += `<div class="small" style="margin:2px 2px 8px">${{ '+EV': '<b>+EV bets:</b> bets where one sportsbook pays more than the fair price (the average of all books with the cut removed). These are the straight bets worth making.', Arbs: '<b>Arbitrage:</b> two books disagree so much that betting both sides locks in a profit. Rare, and they close within minutes.', Screen: '<b>Odds screen:</b> every game\'s moneyline, spread and total side by side, with the fair price, so you can grab the best number.', Pickem: '<b>Pick\'em:</b> PrizePicks lines rated against the sportsbooks.' }[oddsSec] || ''}</div>`;
  const at = Object.entries(O.at || {}).filter(([lg]) => S.league === 'ALL' || lg === S.league).map(([, v]) => v).sort().pop();
  const pAt = Object.entries(O.propsAt || {}).filter(([lg]) => S.league === 'ALL' || lg === S.league).map(([, v]) => v).filter(Boolean).sort().pop();
  const plan = O.plan?.perDay >= 2 ? `about every ${Math.round(O.plan.interval / 60000)} minutes` : 'once a day (free plan)';
  if (oddsSec === '+EV' || oddsSec === 'Arbs') {
    h += `<div class="filters">${seg('okind', ['All', 'Game lines', 'Props'].map((k) => [k, k]), oddsKind)}${oddsSec === '+EV' ? seg('minev', [0, 1, 2, 3, 5].map((v) => [String(v), `${v}%+`]), String(minEv)) : ''}</div>`;
    h += `<div class="small" style="margin:2px 2px 10px">Game lines: ${freshness(at)}. Props: ${freshness(pAt)}. Prices refresh ${plan}, so always confirm the price in the sportsbook first. Showing your books only (change in ⚙︎).</div>`;
  }
  if (oddsSec === '+EV') {
    const list = (O.evs || []).filter(inLeague).filter(kindOk).filter(notStarted).filter((x) => mine.has(x.book) && x.ev * 100 >= minEv);
    if (list.length) h += list.slice(0, 80).map(evCard).join('');
    else {
      const near = (O.evs || []).filter(inLeague).filter(kindOk).filter(notStarted).filter((x) => mine.has(x.book) && x.ev > 0).sort((a, b) => b.ev - a.ev);
      h += `<div class="empty">No +EV bets at ${minEv}%+ on your books right now.</div>`;
      h += near.length ? `<h3>Closest ones (under ${minEv}%)</h3>` + near.slice(0, 10).map(evCard).join('') : oddsFallback();
    }
    h += `<div class="note">How this works: the fair price comes from Pinnacle (the sharpest book) with its cut removed, or from the average of all books when Pinnacle has no price. A bet is +EV when a sportsbook pays more than that fair price. Stake is quarter-Kelly, the size pros use.</div>`;
  } else if (oddsSec === 'Arbs') {
    const list = (O.arbs || []).filter(inLeague).filter(kindOk).filter(notStarted).filter((a) => mine.has(a.a.book) && mine.has(a.b.book) && (!a.c || mine.has(a.c.book)));
    h += list.map(arbCard).join('') || '<div class="empty">No arbitrage between your books right now. They are rare and close within minutes.</div>' + oddsFallback();
  } else if (oddsSec === 'Screen') {
    h += `<div class="small" style="margin:2px 2px 10px">${freshness(at)}. DraftKings lines on game pages update live.</div>`;
    const seen = new Set();
    const gms = (D.odds?.screen || []).filter(inLeague).filter(notStarted).filter((m) => !seen.has(m.game) && seen.add(m.game)).sort((a, b) => new Date(a.start) - new Date(b.start));
    h += gms.map((m) => screenFor(m.gameId, m.game, m.league)).join('') || dkScreen();
  } else {
    const pp = starters((D.props || []).filter(inLeague).filter((p) => p.pp && !p.live));
    h += `<div class="small" style="margin:2px 2px 10px">PrizePicks lines priced against the sportsbooks (DraftKings plus FanDuel, BetMGM, Caesars, Pinnacle and more when available). A pick needs more than ${S.breakeven}% to beat the payout. Tap More or Less to add to your slip.</div>`;
    h += rows(byEdge(pp).slice(0, 60), { showGame: true }) || '<div class="empty">No PrizePicks lines left for today. They\'re pulled once a day (about 10 AM Pacific).</div>' + oddsFallback();
  }
  return h;
}

// Odds page with nothing from the other books: show the app's top picks instead of a blank page.
function oddsFallback() {
  const best = byEdge(starters((D.props || []).filter(inLeague).filter((p) => !p.live))).filter((p) => edgeOf(p).edge > 0);
  if (!best.length) return `<button class="card rowlink" data-goto="best"><b>Nothing to compare right now</b><span class="small">See Best Bets ›</span></button>`;
  return `<h3>Today's top picks instead</h3><div class="small" style="margin:0 2px 8px">From Best Bets, rated against DraftKings' price with its cut removed.</div>` + rows(best.slice(0, 8), { showGame: true, why: true }) + `<button class="card rowlink" data-goto="best"><b>All Best Bets</b><span class="small">Every pick, ranked ›</span></button>`;
}
// Odds screen from DraftKings' own lines (free, updates every 5 minutes) when the other books weren't pulled today.
function dkScreen() {
  const gs = (D.games || []).filter(inLeague).filter((g) => g.state === 'pre' && g.lines && (g.lines.homeML != null || g.lines.total != null)).sort((a, b) => new Date(a.start) - new Date(b.start)).slice(0, 40);
  if (!gs.length) return '<div class="empty">No game lines posted yet. They show here as soon as DraftKings posts them.</div>' + oddsFallback();
  const fair = (arr) => (arr.every((x) => x != null) ? devigN(arr) : null);
  const cell = (pr, f) => `<td class="num">${pr == null ? '–' : odds(pr)}${f != null ? `<div class="small">${pct(f)}</div>` : ''}</td>`;
  let h = '<div class="note">The other sportsbooks are pulled once a day when the free plan\'s credits allow, and today\'s pull hasn\'t happened, so this shows DraftKings\' live lines. The % under each price is the fair chance with DraftKings\' cut removed.</div>';
  for (const g of gs) {
    const L = g.lines, A = g.away.abbr, H = g.home.abbr;
    const three = L.drawML != null;
    const mlF = fair(three ? [L.awayML, L.homeML, L.drawML] : [L.awayML, L.homeML]);
    const spF = fair([L.awaySpreadOdds, L.homeSpreadOdds]);
    const toF = fair([L.overOdds, L.underOdds]);
    const sp = L.spread != null ? Number(L.spread) : null;
    h += `<div class="card screen"><div class="small" style="margin-bottom:6px"><a href="#game/${encodeURIComponent(g.id)}">${esc(A)} @ ${esc(H)}</a> · ${esc(LEAGUE_NAME[g.league] || g.league)} · ${when(g)}</div><div class="scroller"><table>
      <tr><th>DraftKings</th><th class="num">${esc(A)} ML</th><th class="num">${esc(H)} ML</th>${three ? '<th class="num">Draw</th>' : ''}${sp != null ? `<th class="num">${esc(A)} ${-sp > 0 ? '+' : ''}${-sp}</th><th class="num">${esc(H)} ${sp > 0 ? '+' : ''}${sp}</th>` : ''}${L.total != null ? `<th class="num">O ${L.total}</th><th class="num">U ${L.total}</th>` : ''}</tr>
      <tr><td>${bookChip('draftkings')}</td>${cell(L.awayML, mlF?.[0])}${cell(L.homeML, mlF?.[1])}${three ? cell(L.drawML, mlF?.[2]) : ''}${sp != null ? cell(L.awaySpreadOdds, spF?.[0]) + cell(L.homeSpreadOdds, spF?.[1]) : ''}${L.total != null ? cell(L.overOdds, toF?.[0]) + cell(L.underOdds, toF?.[1]) : ''}</tr>
    </table></div></div>`;
  }
  return h;
}

// =================== Live odds straight from ESPN (DraftKings), on the phone ===================
const ESPN_PATH = { NBA: 'basketball/nba', NFL: 'football/nfl', NHL: 'hockey/nhl', EPL: 'soccer/eng.1', LALIGA: 'soccer/esp.1', UCL: 'soccer/uefa.champions', NCAAB: 'basketball/mens-college-basketball', NCAAF: 'football/college-football' };
const CORE_PATH = { NBA: 'basketball/leagues/nba', NFL: 'football/leagues/nfl', NHL: 'hockey/leagues/nhl' };
let liveTimer = null, liveBusy = false;
const impl = (a) => (a == null ? null : a < 0 ? -a / (-a + 100) : 100 / (a + 100));
function devigP(o, u) { // same power method as the data job
  const a = impl(o), b = impl(u); if (a == null || b == null) return null;
  if (a + b <= 1) return a / (a + b);
  let lo = 1, hi = 3; for (let i = 0; i < 40; i++) { const k = (lo + hi) / 2; if (a ** k + b ** k > 1) lo = k; else hi = k; }
  const k = (lo + hi) / 2; return a ** k / (a ** k + b ** k);
}
const amer = (v) => { if (v == null) return null; if (typeof v === 'number') return v; const t = String(v).trim().toUpperCase(); if (t === 'EVEN' || t === 'EV') return 100; const n = Number(t.replace('+', '')); return Number.isFinite(n) ? n : null; };
// Scores and clocks for every live game in a league with ONE request (ESPN pushes back on bursts of requests).
async function refreshScoreboard(league, list) {
  const bust = Math.floor(Date.now() / 10000);
  try {
    const r = await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/${ESPN_PATH[league]}/scoreboard?${{ NCAAB: 'groups=50&limit=400&', NCAAF: 'groups=80&limit=400&' }[league] || ''}_=${bust}`);
    if (!r.ok) return;
    const j = await r.json();
    for (const e of j.events || []) {
      const g = list.find((x) => x.id === e.id); if (!g) continue;
      const c = e.competitions?.[0];
      for (const t of c?.competitors || []) { const side = t.homeAway === 'home' ? g.home : g.away; side.score = t.score; }
      if (c?.status?.type) { g.statusText = c.status.type.shortDetail; g.state = c.status.type.state; }
      g.liveAt = Date.now();
    }
  } catch { /* keep the last values */ }
}
let liveRR = 0;
async function refreshLiveGame(g, { props = true } = {}) {
  const bust = Math.floor(Date.now() / 10000);
  // Score, clock and DraftKings game line
  try {
    const j = await (await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/${ESPN_PATH[g.league]}/summary?event=${g.id}&_=${bust}`)).json();
    const c = j.header?.competitions?.[0];
    for (const t of c?.competitors || []) { const side = t.homeAway === 'home' ? g.home : g.away; side.score = t.score; }
    if (c?.status?.type) { g.statusText = c.status.type.shortDetail; g.state = c.status.type.state; }
    const pc = (j.pickcenter || []).find((x) => /draft/i.test(x.provider?.name || '')) || (j.pickcenter || [])[0];
    if (pc) g.lines = { ...(g.lines || {}), details: pc.details, total: pc.overUnder, spread: pc.spread, homeML: pc.homeTeamOdds?.moneyLine ?? g.lines?.homeML, awayML: pc.awayTeamOdds?.moneyLine ?? g.lines?.awayML, drawML: pc.drawOdds?.moneyLine ?? g.lines?.drawML, overOdds: pc.overOdds ?? g.lines?.overOdds, underOdds: pc.underOdds ?? g.lines?.underOdds };
    if (SOCCER.has(g.league)) {
      for (const r of j.rosters || []) {
        const st = (r.roster || []).filter((a) => a.starter).map((a) => a.athlete?.displayName).filter(Boolean);
        if (st.length >= 11) { g.lineups ||= {}; g.lineups[r.homeAway] = { starters: st, bench: (r.roster || []).filter((a) => !a.starter).map((a) => a.athlete?.displayName).filter(Boolean), formation: r.formation }; }
      }
      if (g.lineups) g.lineups.confirmed = !!(g.lineups.home && g.lineups.away);
    }
    readBox(g, j.boxscore);
    g.liveAt = Date.now(); // only counts as fresh when ESPN actually answered
  } catch { await refreshScoreboard(g.league, [g]); /* summary refused: at least keep the score current */ }
  // Player props (not for soccer: DraftKings only has one-sided soccer player prices)
  if (!props || !CORE_PATH[g.league]) return;
  try {
    const items = [];
    for (let page = 1; page <= 3; page++) {
      const j = await (await fetch(`https://sports.core.api.espn.com/v2/sports/${CORE_PATH[g.league]}/events/${g.id}/competitions/${g.id}/odds/100/propBets?limit=1000&page=${page}&_=${bust}`)).json();
      items.push(...(j.items || [])); if (page >= (j.pageCount || 1)) break;
    }
    const types = D.dkTypes || {};
    const byKey = new Map((D.props || []).filter((p) => p.gameId === g.id).map((p) => [`${p.athleteId}|${p.stat}`, p]));
    for (let i = 0; i + 1 < items.length; i++) {
      const o = items[i], u = items[i + 1];
      const aid = o.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1];
      if (!aid || aid !== u.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1] || o.type?.name !== u.type?.name) continue;
      const line = o.current?.target?.value ?? Number(o.odds?.total?.value);
      if (line !== (u.current?.target?.value ?? Number(u.odds?.total?.value))) continue;
      i++;
      const stat = types[o.type?.name]; if (!stat) continue;
      const p = byKey.get(`${aid}|${stat}`); if (!p) continue;
      const over = amer(o.odds?.american?.value), under = amer(u.odds?.american?.value);
      const f = devigP(over, under); if (f == null) continue;
      p.dk = { ...p.dk, line, over, under, fairOver: f, dkFair: f, updated: new Date().toISOString() };
      p.market = null; // the morning multi-book prices don't apply mid-game
      if (!p.pp) p.line = line;
      p.fairOver = overAt(f, line, lineOf(p), p.stat);
      p.stale = false;
    }
  } catch { /* keep the last values */ }
}
async function liveTick() {
  if (liveBusy || document.hidden || !D) return;
  const r = route();
  const targets = r.game ? [gameById(r.game)].filter((g) => g && g.state === 'in')
    : (S.tab === 'games' ? (D.games || []).filter(inLeague).filter((g) => g.state === 'in') : []);
  if (!targets.length) return;
  liveBusy = true;
  try {
    if (r.game) await refreshLiveGame(targets[0]); // the open game: score, line and every prop
    else {
      // Games list: one scoreboard call per league for scores, plus one game's live line per tick (taking turns).
      const byLg = {};
      for (const g of targets) (byLg[g.league] ||= []).push(g);
      for (const [lg, list] of Object.entries(byLg)) await refreshScoreboard(lg, list);
      const g = targets[liveRR++ % targets.length];
      await refreshLiveGame(g, { props: false });
    }
  } finally { liveBusy = false; }
  if (!document.querySelector('dialog[open]') && !document.activeElement?.matches('input')) render();
}
liveTimer = setInterval(liveTick, 15000);
// While the app is open, pick up new data (new props, new prices) every few minutes without reopening it.
setInterval(() => { if (!document.hidden && D?.updated && Date.now() - new Date(D.updated) > 6 * 60e3 && !document.querySelector('dialog[open]') && !document.activeElement?.matches('input')) load(); }, 60e3);

// ---------- Games (home): live games first, then by start time ----------
function gameCard(g) {
  const props = (D.props || []).filter((p) => p.gameId === g.id);
  const sig = moneySignals(g).length;
  const live = g.state === 'in';
  const L = g.lines || {};
  // Spread per team from DraftKings' "SA -6.5" text: the named team is the favorite.
  const favAbbr = (L.details || '').split(' ')[0];
  const sp = L.spread != null ? Math.abs(L.spread) : null;
  const spreadFor = (t) => sp == null ? '–' : sp === 0 ? 'PK' : t.abbr === favAbbr ? `-${sp}` : `+${sp}`;
  const LC = g.state === 'pre' ? leanColors(g) : {};
  const cell = (v, k) => `<div class="ob static ${LC[k] || ''}" data-k="${esc(g.id)}|${k}"><b>${v}</b></div>`;
  const team = (t, side) => `<div class="tm" style="${teamVar(t)}">${t.logo ? `<img src="${esc(t.logo)}" alt="">` : ''}<div class="tmn"><b>${esc(t.name)}</b><small>${esc(t.record || '')}</small></div>${live ? `<span class="score">${t.score ?? ''}</span>` : ''}</div>
      ${cell(spreadFor(t), `Spread|${side}`)}${cell(L.total != null ? (side === 'away' ? 'O ' : 'U ') + L.total : '–', `Total|${side === 'away' ? 'over' : 'under'}`)}${cell(odds(side === 'away' ? L.awayML : L.homeML), `Winner|${side}`)}`;
  if (SOCCER.has(g.league)) {
    const tot = (side) => L.total != null ? `${side === 'away' ? 'O' : 'U'} ${L.total}` : '–';
    const tm = (t) => `<div class="tm">${t.logo ? `<img src="${esc(t.logo)}" alt="">` : ''}<div class="tmn"><b>${esc(t.name)}</b><small>${esc(t.record || '')}${t.restDays != null ? ` · ${t.restDays}d rest` : ''}</small></div>${live ? `<span class="score">${t.score ?? ''}</span>` : ''}</div>`;
    const evs = (D.odds?.evs || []).filter((x) => x.gameId === g.id).length;
    const tired = ['home', 'away'].filter((s0) => g[s0].restDays != null && g[s0].restDays <= 3).map((s0) => g[s0].abbr);
    return `<a class="ev ${live ? 'livecard' : ''}" href="#game/${encodeURIComponent(g.id)}">
    <div class="evhead"><span class="lgb">${esc(LEAGUE_NAME[g.league] || g.league)}</span>${live ? `<span class="livepill"><span class="dot"></span>LIVE</span> <span>${esc(g.statusText || '')}</span>` : `<span>${when(g)}</span>`}
      <span class="evmore">${evs ? `<b>${evs}</b> +EV` : 'Odds'} ›</span></div>
    <div class="evgrid"><div></div><div class="colh">Win</div><div class="colh">Goals</div><div class="colh"></div>
      ${tm(g.home)}${cell(odds(L.homeML), 'Winner|home')}${cell(tot('away'), 'Total|over')}<div></div>
      <div class="tm"><div class="tmn"><b class="small" style="color:var(--dim)">Draw</b></div></div>${cell(odds(L.drawML), 'Winner|draw')}<div></div><div></div>
      ${tm(g.away)}${cell(odds(L.awayML), 'Winner|away')}${cell(tot('home'), 'Total|under')}<div></div>
    </div>
    <div class="evfoot"><span class="small">${g.lineups?.confirmed ? '✓ Lineups confirmed' : new Date(g.start) - Date.now() < 2 * 3600e3 ? 'Lineups not out yet' : 'Lineups about 1 hr before kickoff'}</span>
      <span class="evtags">${tired.length ? `<span class="tag warn">${esc(tired.join(', '))} short rest</span>` : ''}<span class="tag vio">New sport</span></span></div>
  </a>`;
  }
  const top = topPick(); const hasTop = top && top.gameId === g.id && g.state === 'pre';
  return `<a class="ev tc ${live ? 'livecard' : ''} ${hasTop ? 'topg' : ''}" style="${stripeVar(g)}" href="#game/${encodeURIComponent(g.id)}">
    ${hasTop ? '<span class="topflag">🔥 Top pick in this game</span>' : ''}
    <div class="evhead"><span class="lgb">${esc(g.league)}</span>${live ? `<span class="livepill"><span class="dot"></span>LIVE</span> <span>${esc(g.statusText || '')}</span>` : `<span>${when(g)}</span>`}
      <span class="evmore">${props.filter(available).length ? 'Props' : 'Game'} ›</span></div>
    <div class="evgrid"><div></div><div class="colh">Spread</div><div class="colh">Total</div><div class="colh">Money</div>
      ${team(g.away, 'away')}${team(g.home, 'home')}
    </div>
    ${(g.splits || []).length ? splitBlock(g, g.league === 'NFL' ? 'Spread' : 'Moneyline', true) : ''}
    <div class="evfoot">
      <span class="small">${props.filter(available).length ? `${props.filter(available).length} player props` : COLLEGE.has(g.league) ? 'Game picks only' : 'Player props not posted yet'}</span>
      <span class="evtags">${sig ? `<span class="tag info">${sig} money</span>` : ''}${!live && (g.awayB2B || g.homeB2B) ? '<span class="tag warn">B2B</span>' : ''}${g.weather && g.indoor === false && !g.roof ? `<span class="tag info">${esc(g.weather.text)}</span>` : ''}</span>
    </div>
  </a>`;
}
// ---------- Today: everything worth a look, on one screen ----------
// Small status links above the games (yesterday's record, pending bets). No picks here: those are in Best Bets.
function homeLinks() {
  let h = '';
  const yd = new Date(Date.now() - 86400e3).toLocaleDateString('en-CA');
  const yrec = (D.record?.recent || []).filter((k) => new Date(k.start).toLocaleDateString('en-CA') === yd && inLeague(k));
  if (yrec.length) { const w = yrec.filter((k) => k.outcome === 'win').length, l = yrec.filter((k) => k.outcome === 'loss').length; h += `<button class="card rowlink" data-goto="log"><b>Yesterday the app's picks went <span class="${w / Math.max(1, w + l) >= 0.542 ? 'green' : 'red'}">${w}-${l}</span></b><span class="small">Full record in My Bets ›</span></button>`; }
  const pending = bets.filter((b) => b.result === 'pending');
  if (pending.length) h += `<button class="card rowlink" data-goto="log"><b>${pending.length} bet${pending.length > 1 ? 's' : ''} pending</b><span class="small">Tap to see them and mark results ›</span></button>`;
  return h;
}
function homeFooter() {
  let h = '';
  if (!S.tipDone) h += `<div class="card tip"><b>How to use it</b><ul class="small tiplist"><li>Tap a game to see every player prop, like your sportsbook. The app's best picks are in the <b>Best Bets</b> tab.</li><li><span class="green">Green %</span> = better than PrizePicks' break-even. Tap <b>More</b> or <b>Less</b> to add a pick to your slip.</li><li>Tap a name for hit rates, matchups and injuries. Always confirm the line before you bet.</li></ul><button class="mini" data-tipdone="1">Got it</button></div>`;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!standalone && !S.a2hsDone && (ios || deferredInstall)) h += `<div class="card tip"><b>Put Bet Finder on your home screen</b><div class="small" style="margin:4px 0 8px">${ios ? 'In Safari, tap the Share button, then “Add to Home Screen”. It opens like an app and loads faster.' : 'Install it so it opens like an app and loads faster.'}</div>${!ios && deferredInstall ? '<button class="mini" data-install="1">Install</button> ' : ''}<button class="mini" data-a2hsdone="1">Not now</button></div>`;
  h += `<div style="text-align:center;margin:10px 0 4px"><button class="mini" data-share="1">Share Bet Finder with a friend</button></div>`;
  return h;
}
function viewGames() {
  const all = (D.games || []).filter(inLeague);
  const live = all.filter((g) => g.state === 'in').sort((a, b) => new Date(a.start) - new Date(b.start));
  const upcoming = all.filter((g) => g.state === 'pre').sort((a, b) => new Date(a.start) - new Date(b.start));
  let h = homeLinks() + lockCard();
  if (all.some((g) => g.state === 'pre' && g.lines)) h += `<div class="legend small"><span><i style="background:var(--green)"></i>★ Strong favorite</span><span><i style="background:var(--violet)"></i>◆ Lean</span><span><i style="background:var(--amber)"></i>● Slight lean</span><span>Tap a game for why</span></div>`;
  const favProps = byEdge((D.props || []).filter(inLeague).filter((p) => isFav(p) && available(p)));
  if (favProps.length) {
    const seen = new Set(); const firstEach = favProps.filter((p) => !seen.has(favKey(p)) && seen.add(favKey(p)));
    h += `<h2>★ Your players today</h2>` + rows(firstEach.slice(0, 10), { showGame: true }) + '<div class="small" style="margin:-2px 2px 10px">Their best prop each. Tap a game for the rest.</div>';
  }
  if (live.length) {
    const ago = Math.round((Date.now() - new Date(D.updated)) / 60000);
    const fresh = live.every((g) => g.liveAt && Date.now() - g.liveAt < 60000);
    h += `<h2><span class="dot"></span>Live now</h2><div class="small" style="margin:-4px 2px 8px">${fresh ? 'Scores and DraftKings lines update every 15 seconds. Open a game for live props.' : `Loading live odds… (last full update ${ago} min ago)`}</div>` + live.map(gameCard).join('');
  }
  if (!upcoming.length && !live.length) return h + `<div class="warncard"><b>No upcoming games for this sport right now</b><div class="small">Pick another sport above, or check back later. The app checks for new games and lines every 5 minutes.</div></div>` + homeFooter();
  let lastDay = null;
  for (const g of upcoming) {
    const day = dayLabel(g.start);
    if (day !== lastDay) { h += `<h2>${day}</h2>`; lastDay = day; }
    h += gameCard(g);
  }
  return h + homeFooter();
}


// Game picks live in lean.js (shared with the data job so they can be graded).
// The app's game picks, plus who's hurt on each side so the pick can be sanity-checked.
// Game lines move within seconds of injury news, so injuries are shown as context, not as an extra boost.
function gameLean(g) {
  const ls = gameLeanCore(g, D.odds?.screen); if (!ls) return ls;
  const hurt = (t) => {
    const list = (D.injuries || []).filter((i) => i.league === g.league && i.team === t.name);
    const out = list.filter((i) => /^out$|doubtful|suspen|injured reserve/i.test(i.status || '')).map((i) => i.player);
    const q = list.filter((i) => /questionable|day-to-day|game.time/i.test(i.status || '')).map((i) => i.player);
    const few = (a) => a.slice(0, 3).join(', ') + (a.length > 3 ? ` +${a.length - 3}` : '');
    return out.length || q.length ? `${t.abbr}${out.length ? ` out: ${few(out)}` : ''}${q.length ? `${out.length ? ';' : ''} questionable: ${few(q)}` : ''}` : '';
  };
  const inj = [hurt(g.away), hurt(g.home)].filter(Boolean);
  if (inj.length) for (const l of ls) l.ctx = [...(l.ctx || []), `Injuries (already in the line): ${inj.join(' · ')}`];
  return ls;
}
function leanColors(g) {
  const c = {};
  for (const l of gameLean(g) || []) {
    const strong = l.label === 'Lean' || l.label === 'Strong favorite', mild = l.label === 'Slight lean' || l.label === 'Favored';
    if (!strong && !mild) continue;
    c[`${l.name}|${l.key}`] = tierOf(l.label)?.c || (strong ? 'lg' : 'ly');
  }
  return c;
}
// Game page: the app's three picks in one line (colored), tap to see the reasons.
function leanSummary(g) {
  const ls = gameLean(g); if (!ls) return '';
  const cls = (l) => tierOf(l.label)?.css || 'dim';
  return `<details class="card leansum" open><summary><b>App's picks</b> ${ls.map((l) => `<span class="${cls(l)}">${tierOf(l.label) ? tierOf(l.label).m + ' ' : ''}${esc(l.side)}</span>`).join(' · ')} <span class="small">Why ›</span></summary>${leanCard(g, false, true)}</details>`;
}
// Confidence tiers, one look everywhere: Strong favorite = green ★, Lean = violet ◆, Slight lean / Favored = amber ●.
// Each color comes with its own shape so it reads without color too.
const TIER = { 'Strong favorite': { c: 'lg', tag: 'good', m: '★', css: 'green' }, Lean: { c: 'lv', tag: 'vio', m: '◆', css: 'violet' },
  'Slight lean': { c: 'ly', tag: 'warn', m: '●', css: 'amber' }, Favored: { c: 'ly', tag: 'warn', m: '●', css: 'amber' } };
const tierOf = (label) => TIER[label] || null;
const tierLabel = (label) => { const t = tierOf(label); return t ? `<span class="${t.css}">${t.m} ${esc(label)}</span>` : esc(label); };
const leanTag = (l) => tierOf(l.label)?.tag || '';
const leanList = (arr, cls) => (arr?.length ? `<ul class="small leanwhy">${arr.map((r) => `<li${cls ? ` class="${cls}"` : ''}>${esc(r)}</li>`).join('')}</ul>` : '');
const leanRow = (l) => `<div class="leanrow"><div class="between"><div><span class="small">${l.name}</span><div class="name">${esc(l.side)}</div></div><div style="text-align:right"><span class="tag ${leanTag(l)}">${tierOf(l.label) ? tierOf(l.label).m + ' ' : ''}${esc(l.label)}</span><div class="small">${Math.round(l.prob * 100)}%</div></div></div>
  ${l.reasons.length ? leanList(l.reasons, 'green') : '<div class="small">No signals either way. The line looks fair.</div>'}${leanList(l.against, 'red')}${leanList(l.ctx, '')}</div>`;
const LEAN_NOTE = '<div class="small" style="margin-top:6px">Game lines are the sharpest prices in betting, so these are small edges at best. "Coin flip" means the app sees no real edge.</div>';
function leanCard(g, showGame = false, bare = false) {
  const ls = gameLean(g); if (!ls) return '';
  if (bare) return `<div class="leancard">${ls.map(leanRow).join('')}${LEAN_NOTE}</div>`;
  return `<div class="card leancard">${showGame ? `<a class="small" href="#game/${encodeURIComponent(g.id)}">${esc(g.away.name)} @ ${esc(g.home.name)} · ${when(g)} ›</a>` : '<b>The app\'s read on this game</b>'}${ls.map(leanRow).join('')}${LEAN_NOTE}</div>`;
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
    ${g.state === 'in' ? `<div class="small" style="margin-top:6px"><span class="dot"></span>${g.liveAt ? `Live DraftKings odds, updated ${Math.max(0, Math.round((Date.now() - g.liveAt) / 1000))}s ago. Refreshes every 15 seconds while this page is open.` : 'Loading live odds…'}</div>` : ''}
  </div>
  ${g.state === 'pre' ? screenFor(g.id, `${g.away.abbr} @ ${g.home.abbr}`, g.league) : ''}`;
  const soccer = SOCCER.has(g.league);
  if (soccer) {
    // Soccer: match page first, then the same player-prop sections as the other sports.
    h += soccerPage(g);
    if (!props.length) return h + `<h2>Player props</h2><div class="small">${g.state === 'pre' ? 'DraftKings player props for this match aren\'t posted yet. They usually go up a day or two before kickoff.' : 'Player props are shown before kickoff only.'}</div>`;
    h += '<h2>Player props</h2><div class="small" style="margin:0 2px 6px"><span class="tag warn">Estimate</span> DraftKings only prices the Over on soccer props, so chances are estimates.</div>';
  } else if (g.state === 'pre') h += keyNumberNote(g) + factorsCard(g);
  const college = COLLEGE.has(g.league);
  const sec = soccer && !['best', 'players'].includes(gameSection) ? 'players' : college && ['best', 'players'].includes(gameSection) ? 'teams' : gameSection;
  if (g.state === 'pre') h += leanSummary(g);
  if (college) h += `<div class="note">College has game picks only. No free source carries college player props (DraftKings doesn't publish them to ESPN), so there's no Players tab.${g.neutral ? ' Neutral site, so no home-field edge is counted.' : ''}</div>`;
  const moreTab = g.more && g.state === 'pre' ? [['more', 'More bets']] : [];
  h += seg('gsec', college ? [['teams', 'Team Stats'], ['money', 'Public & Money'], ['injuries', 'Injuries'], ...moreTab] : soccer ? [['players', 'Players & Props'], ['best', `Best Bets (${best.length})`]] : [['players', 'Players & Props'], ['best', `Best Bets (${best.length})`], ...moreTab, ['money', 'Public & Money'], ['teams', 'Team Stats'], ['injuries', 'Injuries']], sec);

  if (sec === 'best') {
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
  } else if (sec === 'players') {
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
  } else if (sec === 'more') {
    h += moreBets(g);
  } else if (sec === 'teams') {
    h += teamCompare(g);
  } else if (sec === 'money') {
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
  } else if (sec === 'injuries') {
    for (const side of ['away', 'home']) {
      const list = (D.injuries || []).filter((i) => i.league === g.league && i.team === g[side].name);
      h += `<h2>${esc(g[side].name)}</h2>` + (list.length ? list.map((i) => `<div class="card"><div class="between"><b>${esc(i.player)}</b><span class="tag ${/out/i.test(i.status) ? 'bad' : 'warn'}">${esc(i.status)}</span></div><div class="small">${esc(i.pos || '')} ${esc(i.note || '')}</div></div>`).join('') : '<div class="small">No injuries listed.</div>');
    }
  }
  return h;
}

// Team totals (hockey and NBA): the app's pick on each team's main line, with every other line DraftKings has one tap away.
const TT_NOTES = {
  NHL: 'Goals one team scores in regulation. Overtime and shootout goals don\'t count. Chances have DraftKings\' cut removed.',
  NBA: 'Points one team scores, overtime included. Chances have DraftKings\' cut removed. The lean comes from the last 10 games when they point 4+ points away from the line.',
};
const ttNote = (lg) => `<div class="small" style="margin:0 2px 8px">${TT_NOTES[lg] || ''}</div>`;
function teamTotalCards(g, showGame = false) {
  const btn = (label, price, fair, on) => `<div class="ob static ${on ? 'ly' : ''}"><small>${label}</small><b>${pct(fair)}</b><small>${odds(price)}</small></div>`;
  const unit = g.league === 'NHL' ? 'goals' : 'points';
  return teamTotalLeans(g).map((l) => {
    const x = l.x, lean = l.label === 'Slight lean';
    const alts = g.more.teamTotals.filter((y) => y.market === x.market && y.team === x.team && !y.main && y.fairOver >= 0.05 && y.fairOver <= 0.95);
    const why = x.proj == null ? 'Not enough recent games to project' : x.implied != null ? `Last 10 games project ${x.proj} ${unit}, the price says ${x.implied}` : `Last 10 games project ${x.proj} ${unit} vs the ${x.line} line`;
    return `<div class="card ttcard">${showGame ? `<a class="small" href="#game/${encodeURIComponent(g.id)}">${esc(g.away.abbr)} @ ${esc(g.home.abbr)} · ${when(g)} ›</a>` : ''}
      <div class="between"><div><b>${esc(l.side)}</b> ${unit}<div><span class="tag ${leanTag(l)}">${lean ? '● ' : ''}${esc(l.label)}</span></div><div class="small">${why}</div></div>
      <div class="obtns">${btn('Over', x.over, x.fairOver, lean && l.key === 'over')}${btn('Under', x.under, 1 - x.fairOver, lean && l.key === 'under')}</div></div>
      ${alts.length ? `<details style="margin-top:6px"><summary class="small">Other lines (${alts.length})</summary><table><tr><th>Line</th><th class="num">Over</th><th class="num">Under</th></tr>${alts.map((y) => `<tr><td>${y.line}</td><td class="num">${odds(y.over)} <span class="small">${pct(y.fairOver)}</span></td><td class="num">${odds(y.under)} <span class="small">${pct(1 - y.fairOver)}</span></td></tr>`).join('')}</table></details>` : ''}</div>`;
  }).join('');
}
// One-way (Yes only) markets across every game of a sport, grouped for the Best Bets filters.
const ONEWAY_CATS = {
  NHL: { 'Goal scorers': /^(goal|goal2|goal3)$/, 'Power play': /^ms:ppp:/, Goalie: /^ms:saves:/ },
  NBA: { Specials: /^(dd|td3|first|firstTeam)$/, Points: /^ms:pts:/, Rebounds: /^ms:reb:/, Assists: /^ms:ast:/, Threes: /^ms:threes:/, Combos: /^ms:(pa|pr|ra|pra):/, Defense: /^ms:(stl|blk|stocks):/ },
};
function oneWayList(lg, cat) {
  const re = ONEWAY_CATS[lg]?.[cat]; if (!re) return '';
  const list = (D.games || []).filter((g) => g.league === lg && g.state === 'pre').flatMap((g) => (g.more?.oneway || []).filter((x) => re.test(x.code)).map((x) => ({ ...x, g })));
  let h = '';
  for (const mk of [...new Set(list.map((x) => x.market))]) {
    const all = list.filter((x) => x.market === mk).sort((a, b) => b.est - a.est);
    const row = (x) => `<tr><td><a href="#game/${encodeURIComponent(x.g.id)}">${esc(x.player)}</a>${x.need != null ? ` <b>${x.need}+</b>` : ''} <span class="small">${esc(x.team || `${x.g.away.abbr} @ ${x.g.home.abbr}`)}</span>${x.lean ? ' <span class="tag good" style="font-size:10px">✓ Stats like it</span>' : ''}</td><td class="num">${odds(x.price)}</td><td class="num">~${pct(x.est)}</td><td class="num">${x.hit ? `${x.hit.k}/${x.hit.n}` : '–'}</td></tr>`;
    h += `<div class="card"><b>${esc(mk)}</b><table><tr><th>Player</th><th class="num">Price</th><th class="num">Chance</th><th class="num">Lately</th></tr>${all.slice(0, 25).map(row).join('')}</table>${all.length > 25 ? `<div class="small" style="margin-top:6px">Most likely 25 of ${all.length}. Open a game for the rest.</div>` : ''}</div>`;
  }
  return h && `<div class="note"><span class="tag warn">Estimate</span> DraftKings only prices the Yes side here. "Lately" is how often the player did it in the last 10 games.</div>` + h;
}

// Every other DraftKings market for this game: team totals (with the app's lean), halves/quarters/periods, scorers.
function moreBets(g) {
  const M = g.more; if (!M) return '<div class="empty">No other markets posted for this game yet.</div>';
  const cell = (label, price, fair, on) => `<div class="ob static ${on ? 'ly' : ''}"><small>${esc(label)}</small><b>${pct(fair)}</b><small>${odds(price)}</small></div>`;
  let h = '<div class="note">Every other market DraftKings has for this game. Percentages are the fair chance with DraftKings\' cut removed. Prices refresh every 5 minutes.</div>';
  const ttMain = teamTotalLeans(g);
  if (ttMain.length) h += '<h3>Team totals</h3>' + ttNote(g.league) + teamTotalCards(g);
  const ttRest = M.teamTotals.filter((x) => !ttMain.some((l) => l.x.market === x.market));
  if (ttRest.length) {
    h += `<h3>${ttMain.length ? 'Team totals by half and quarter' : 'Team totals'}</h3>`;
    for (const x of ttRest) {
      const why = x.proj != null ? `Last 10 games project about ${x.proj}${x.lean ? ` · <span class="amber">● Slight lean ${x.lean === 'Over' ? 'Over' : 'Under'}</span>` : ' · no lean'}` : 'No team-form projection for this one';
      h += `<div class="card"><div class="between"><div><b>${esc(x.team)}</b> <span class="small">${esc(x.market)} ${x.line}</span><div class="small">${why}</div></div><div class="obtns">${cell('Over', x.over, x.fairOver, x.lean === 'Over')}${cell('Under', x.under, 1 - x.fairOver, x.lean === 'Under')}</div></div></div>`;
    }
  }
  if (M.yesno?.length) {
    h += '<h3>Game specials</h3>' + M.yesno.map((x) => `<div class="card"><div class="between"><div><b>${esc(x.market)}</b>${x.est ? '<div class="small">Only Yes is priced, so this is an estimate.</div>' : ''}</div><div class="obtns">${cell('Yes', x.yes, x.fairYes)}${x.no != null ? cell('No', x.no, 1 - x.fairYes) : ''}</div></div></div>`).join('');
  }
  if (M.periods.length) {
    h += '<h3>Halves, quarters and periods</h3><div class="card"><table><tr><th>Market</th><th class="num">Side</th><th class="num">Price</th><th class="num">Fair</th></tr>';
    for (const x of M.periods) {
      const rows = x.kind === 'total' ? [[`Over ${x.line}`, x.over, x.fairOver], [`Under ${x.line}`, x.under, 1 - x.fairOver]]
        : x.kind === 'spread' ? [[`${x.teamA} ${x.pointA > 0 ? '+' : ''}${x.pointA}`, x.a, x.fairA], [`${x.teamB} ${-x.pointA > 0 ? '+' : ''}${-x.pointA}`, x.b, 1 - x.fairA]]
        : x.kind === 'ml3' ? [[x.teamA, x.a, x.fairA], [x.teamB, x.b, x.fairB], ['Tie', x.c, x.fairC]] : [[x.teamA, x.a, x.fairA], [x.teamB, x.b, 1 - x.fairA]];
      h += rows.map((r, i) => `<tr><td>${i ? '' : esc(x.market)}</td><td class="num">${esc(r[0])}</td><td class="num">${odds(r[1])}</td><td class="num">${pct(r[2])}</td></tr>`).join('');
    }
    h += '</table><div class="small" style="margin-top:6px">The app has no model for these yet, so it shows the fair price only (no pick).</div></div>';
  }
  if (M.oneway.length) {
    h += '<h3>Scorers, milestones and specials</h3><div class="note"><span class="tag warn">Estimate</span> DraftKings only prices the Yes side, so the chance is an estimate. "Lately" is how often the player did it in their last games. Use these as leans, not locks.</div>';
    let cur = null;
    for (const x of M.oneway) {
      if (x.market !== cur) { h += `${cur ? '</table></div>' : ''}<div class="card"><b>${esc(x.market)}</b><table><tr><th>Player</th><th class="num">Price</th><th class="num">Chance</th><th class="num">Lately</th></tr>`; cur = x.market; }
      h += `<tr><td>${esc(x.player)}${x.need != null ? ` <b>${x.need}+</b>` : ''} <span class="small">${esc(x.team || '')}</span>${x.lean ? ' <span class="tag good" style="font-size:10px">✓ Stats like it</span>' : ''}</td><td class="num">${odds(x.price)}</td><td class="num">~${pct(x.est)}</td><td class="num">${x.hit ? `${x.hit.k}/${x.hit.n}` : '–'}</td></tr>`;
    }
    h += '</table></div>';
  }
  return h;
}

// Soccer game page: +EV prices for this match, lineups, rest, team form.
function soccerPage(g) {
  let h = `<div class="note">Soccer is new in the app, so its picks have no track record yet. Prices for other books come once a day when credits allow; DraftKings' line above updates live. There's no PrizePicks soccer feed, and DraftKings only offers one-sided soccer player prices, so player props aren't ranked.</div>`;
  const evs = (D.odds?.evs || []).filter((x) => x.gameId === g.id && myBooks().includes(x.book));
  h += `<h2>+EV bets in this match</h2>` + (evs.map(evCard).join('') || '<div class="small" style="margin:0 2px 10px">None right now (or no multi-book prices pulled for this match yet).</div>');
  const L = g.lineups;
  h += '<h2>Lineups</h2>';
  if (L?.confirmed) {
    h += `<div class="card"><div class="two">${['home', 'away'].map((s0) => `<div><b>${esc(g[s0].abbr)}</b> <span class="small">${esc(L[s0].formation || '')}</span><div class="small" style="margin-top:4px">${L[s0].starters.map(esc).join('<br>')}</div></div>`).join('')}</div></div>`;
  } else h += `<div class="small" style="margin:0 2px 10px">Not confirmed yet. Teams post lineups about an hour before kickoff; big names resting changes the price a lot.</div>`;
  const rest = (t) => (t.restDays == null ? '–' : `${t.restDays} days${t.restDays <= 3 ? ' ⚠' : ''}`);
  h += `<h2>Team form</h2><div class="card"><table><tr><th></th><th class="num">${esc(g.home.abbr)}</th><th class="num">${esc(g.away.abbr)}</th></tr>
    <tr><td>Record (W-D-L)</td><td class="num">${esc(g.home.record || '–')}</td><td class="num">${esc(g.away.record || '–')}</td></tr>
    <tr><td>Rest since last match</td><td class="num">${rest(g.home)}</td><td class="num">${rest(g.away)}</td></tr></table>
    <div class="small" style="margin-top:6px">⚠ = 3 days or less. Teams on short rest rotate players and tire late, which tends to help unders and the fresher side.</div></div>`;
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
  if (g.weather && g.indoor === false && !g.roof) h += `<div class="card"><b>Weather</b><div class="small">${esc(g.weather.text)} ${g.weather.temp ?? ''}° at ${esc(g.venue || '')}</div></div>`;
  for (const t of [a, b]) {
    if (!t.leaders?.length) continue;
    h += `<h3>${esc(t.name)} leaders</h3><div class="card"><table>${t.leaders.map((l) => `<tr><td>${esc(l.label)}</td><td>${esc(l.player)}</td><td class="num">${esc(l.value)}</td></tr>`).join('')}</table></div>`;
  }
  if (!labels.length && !a.leaders?.length) h += '<div class="small">ESPN hasn\'t posted season stats for this matchup yet.</div>';
  return h;
}

const pairCard = (x) => `<div class="card"><div class="name">${esc(x.a.player)} ${edgeOf(x.a).side === 'Over' ? 'More' : 'Less'} ${edgeOf(x.a).line} ${esc(x.a.statLabel)}<br>+ ${esc(x.b.player)} ${edgeOf(x.b).side === 'Over' ? 'More' : 'Less'} ${edgeOf(x.b).line} ${esc(x.b.statLabel)}</div><div class="small" style="margin-top:4px">${esc(x.why)}</div>${x.j ? `<div style="margin-top:6px"><span class="tag good">Hit together in ${x.j.both} of their last ${x.j.n} shared games (about ${x.j.expected} if unrelated)</span></div>` : ''}</div>`;

// ---------- Overall best bets ----------
function viewBest() {
  const all = starters((D.props || []).filter(inLeague).filter((p) => !p.live));
  const best = byEdge(all).filter((p) => edgeOf(p).edge > 0);
  // Hockey always shows its filters, even when nothing in one clears the break-even, so the props are easy to find.
  // Hockey and NBA always show their filters, even when nothing in one clears the break-even, so the props are easy to find.
  const lg = S.league, FULL = { NHL: ['Points', 'Assists', 'Shots', 'Goalie'], NBA: ['Points', 'Rebounds', 'Assists', 'Threes', 'Combos', 'Defense'] };
  const nhl = !!FULL[lg], EXTRA = { NHL: ['Goal scorers', 'Power play'], NBA: ['Specials'] }[lg] || [];
  const cats = ['All', 'Games', ...(nhl ? ['Team totals'] : []), ...(favs.size ? ['Favs'] : []), ...CATS.map(([c]) => c).filter((c) => (nhl && FULL[lg].includes(c)) || best.some((p) => catOf(p.stat) === c)), ...EXTRA, 'Pairs', 'Money'];
  if (!cats.includes(bestCat)) bestCat = 'All';
  let h = `<h2>Overall best bets</h2>` + seg('bcat', cats.map((c) => [c, c === 'All' ? `All (${best.length})` : c === 'Games' ? 'Game picks' : c === 'Money' ? 'Sharp money' : c === 'Favs' ? '★ Favorites' : c]), bestCat);
  if (bestCat === 'All') {
    h += `<div class="small" style="margin:6px 2px">Every game, ranked by edge vs your ${S.breakeven}% PrizePicks break-even (${+S.breakeven === 54.2 ? '5 or 6-pick Flex' : 'set in ⚙︎'}). A straight DraftKings bet at -110 needs 52.4%, but these chances come from DraftKings\' own price with its cut taken out, so DraftKings\' own price is never a good bet on its own. For straight bets, use the +EV list in Odds. Tap a pick for details.</div>`;
    // Picks hidden only because they're depth players (bench filter off): say so instead of hiding them silently.
    const benchBest = S.bench ? [] : byEdge((D.props || []).filter(inLeague).filter((p) => !p.live && p.role === 'bench' && available(p))).filter((p) => edgeOf(p).edge > 0);
    const benchNote = benchBest.length ? `<div class="note">${benchBest.length} more pick${benchBest.length > 1 ? 's' : ''} from depth players ${benchBest.length > 1 ? 'are' : 'is'} hidden (${benchBest.slice(0, 3).map((p) => `${esc(p.player)} ${esc(p.statLabel)} ${edgeOf(p).side === 'Over' ? 'More' : 'Less'} ${edgeOf(p).line}, ${pct(edgeOf(p).prob, 1)}`).join('; ')}). Turn on "Show bench players" in ⚙︎ to see them.</div>` : '';
    if (best.length) h += rows(best.slice(0, 40), { showGame: true, why: true }) + benchNote;
    else {
      // No prop clears the bar: still show what the app picks. Its strongest game picks first, then every prop with its lean.
      const strongLean = (D.games || []).filter(inLeague).filter((g) => g.state === 'pre' && g.lines)
        .filter((g) => (gameLean(g) || []).some((l) => l.label === 'Lean' || (l.label === 'Slight lean' && l.name !== 'Winner')));
      h += noPicksMsg() + benchNote;
      if (strongLean.length) h += `<h3 style="margin-top:12px">The app's game picks</h3><div class="small" style="margin:0 2px 6px">Over/under and spread leans for today's games. Tap a card for the reasons.</div>` + strongLean.slice(0, 6).map((g) => leanCard(g, true)).join('');
      h += fallbackList(40);
    }
  } else if (bestCat === 'Favs') {
    const list = byEdge(all.filter(isFav));
    h += rows(list.slice(0, 60), { showGame: true }) || '<div class="empty">Tap ☆ next to a player to add favorites.</div>';
  } else if (bestCat === 'Pairs') {
    const pairs = correlated(byEdge(all).slice(0, 100));
    h += pairs.map(pairCard).join('') || '<div class="empty">No correlated pairs right now.</div>';
  } else if (bestCat === 'Games') {
    // The app's read on every upcoming game, strongest leans first.
    const rank = (g) => { const ls = gameLean(g) || []; return ls.filter((l) => l.name !== 'Winner' && l.label === 'Lean').length * 2 + ls.filter((l) => l.name !== 'Winner' && l.label === 'Slight lean').length; };
    const games = (D.games || []).filter(inLeague).filter((g) => g.state === 'pre' && g.lines).sort((a, b) => rank(b) - rank(a) || new Date(a.start) - new Date(b.start));
    h += `<div class="small" style="margin:6px 2px">Over/under, spread and winner for each game, from the market price plus sharp money, line moves, weather, referees and rest. Strongest leans first.</div>`;
    h += games.slice(0, 40).map((g) => leanCard(g, true)).join('') || '<div class="warncard"><b>No upcoming games with lines right now</b><div class="small">Check back once the books post lines.</div></div>';
    h += `<h2 style="margin-top:16px">How the game picks did</h2>` + allTimeCard() + gameResultsList(40);
  } else if (bestCat === 'Money') {
    const games = (D.games || []).filter(inLeague).filter((g) => g.state !== 'post');
    const sigs = games.flatMap(moneySignals).sort((a, b) => b.w - a.w);
    h += sigs.map((f) => signalCard(f)).join('') || '<div class="empty">No strong money signals right now.</div>';
  } else if (bestCat === 'Team totals') {
    const cards = (D.games || []).filter((g) => g.league === lg && g.state === 'pre').map((g) => [g, teamTotalLeans(g).filter((l) => l.label === 'Slight lean').length])
      .sort((a, b) => b[1] - a[1] || new Date(a[0].start) - new Date(b[0].start)).map(([g]) => teamTotalCards(g, true)).join('');
    h += ttNote(lg) + (cards || '<div class="warncard"><b>No team totals posted yet</b><div class="small">DraftKings usually posts them the day of the game.</div></div>');
  } else if (EXTRA.includes(bestCat)) {
    h += oneWayList(lg, bestCat) || '<div class="warncard"><b>Not posted yet</b><div class="small">DraftKings usually posts these the day of the game.</div></div>';
  } else {
    const mine = best.filter((p) => catOf(p.stat) === bestCat);
    h += rows(mine.slice(0, 40), { showGame: true, why: true });
    if (nhl) {
      // Every priced line, including the ones the app doesn't rank (a type that lost to the closing line, or a lopsided price).
      const others = all.filter((p) => catOf(p.stat) === bestCat && !(edgeOf(p)?.edge > 0));
      const likely = (p) => probFor(p, 'Over') ?? 0;
      const rest = [...byEdge(others), ...others.filter((p) => !edgeOf(p)).sort((a, b) => likely(b) - likely(a))];
      const weak = others.length && others.every(weakCat);
      if (weak) h += `<div class="note">These are listed but not ranked as best bets. The app's past ${lg} ${esc(bestCat.toLowerCase())} picks got slightly worse prices than the closing line, so it doesn't call an edge on them.</div>`;
      if (rest.length) h += `<h3>${weak ? 'Every line, best chance of More first' : mine.length ? 'Every other line' : 'Nothing clears your break-even yet. Every line:'}</h3>` + rows(rest.slice(0, 60), { showGame: true }) + (rest.length > 60 ? `<div class="small" style="margin:0 2px 8px">Showing 60 of ${rest.length}. Open a game for the rest.</div>` : '');
      const ow = oneWayList(lg, bestCat); if (ow) h += `<h3>${lg === 'NHL' ? 'Save milestones' : 'Milestones (20+, 25+…)'}</h3>${ow}`;
      if (!mine.length && !rest.length && !ow) h += `<div class="warncard"><b>Not posted yet</b><div class="small">Check back closer to game time.${lg === 'NHL' ? ' Goalie lines go up once DraftKings expects a starter.' : ''}</div></div>`;
    }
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
    const boosts = starters(all).filter((p) => !p.live && (p.without || []).some((w) => w.wo.n >= 3 && w.wo.avg >= w.w.avg * 1.12 && w.wo.avg - w.w.avg >= 1))
      .sort((a, b) => Math.max(...b.without.map((w) => w.wo.avg / (w.w.avg || 1))) - Math.max(...a.without.map((w) => w.wo.avg / (w.w.avg || 1))));
    h += `<h2>Teammate out boosts</h2><div class="small" style="margin:0 2px 6px">A teammate is out today, and this player's numbers go up when he's missing (this season, 3+ games each way). Tap for the split.</div>` + (rows(boosts.slice(0, 25), { showGame: true }) || '<div class="small">None right now.</div>');
    h += `<h2>Hot streaks</h2><div class="small" style="margin:0 2px 6px">Over this line in 8+ of the last 10. Context, not an edge: streaks don't predict much on their own, so go by the fair % on each pick.</div>` + (rows(hot.filter((p) => p.hits.l10 >= 0.8).slice(0, 25), { showGame: true }) || '<div class="small">None right now.</div>');
    h += `<h2>Cold streaks</h2><div class="small" style="margin:0 2px 6px">Under this line in 8+ of the last 10. Context, not an edge: go by the fair % on each pick.</div>` + (rows(hot.filter((p) => p.hits.l10 <= 0.2).slice(0, 25), { showGame: true }) || '<div class="small">None right now.</div>');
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
  // When a sport tab is picked, the headline record and the graded list are for that sport only.
  const lg = S.league === 'ALL' ? null : S.league;
  const socLg = lg === 'SOCCER' || SOCCER.has(lg);
  const a = !lg ? R.all : socLg ? null : R.byLeague?.[lg];
  const recent = (R.recent || []).filter(inLeague);
  const sportName = lg ? (lg === 'SOCCER' ? 'soccer' : LEAGUE_NAME[lg] || lg) : '';
  if (lg && !a?.picks) return `<h2>The app's record${sportName ? ` · ${esc(sportName)}` : ''}</h2><div class="note">No graded ${esc(sportName)} picks yet.${socLg ? ' Soccer props are estimates, so they aren\'t tracked.' : ''} Pick "All" above to see the full record.</div>`;
  return `<h2>The app's record${sportName ? ` · ${esc(sportName)}` : ''}</h2><div class="card">
    <div class="small">All-time: every pick that beat 54.2% when it showed up, since ${esc(new Date(R.since).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }))}. Nothing ever drops off. Picks need to win more than ${pct(R.breakeven, 1)} to make money on 5 or 6-pick Flex.</div>
    <div class="stats" style="margin-top:8px;grid-template-columns:repeat(3,1fr)">
      <div><div class="small">Won</div><div class="big ${a.winPct == null ? '' : a.winPct >= R.breakeven ? 'green' : 'red'}">${a.winPct == null ? '–' : pct(a.winPct, 1)}</div></div>
      <div><div class="small">Record</div><div class="big">${a.wins}-${a.losses}</div></div>
      <div><div class="small">Beat the closing line</div><div class="big">${a.beatClose == null ? '–' : pct(a.beatClose)}</div></div>
    </div>
    <table style="margin-top:8px"><tr><th></th><th class="num">W-L</th><th class="num">Won</th><th class="num">Beat close</th><th class="num">Pending</th></tr>
      ${lg ? '' : line('Last 7 days', R.week) + Object.entries(R.byLeague || {}).map(([k, r]) => line(k, r)).join('') + line('Overs', R.bySide?.Over) + line('Unders', R.bySide?.Under) + line('Other books checked', R.byBooks?.checked) + line('DraftKings only', R.byBooks?.dkOnly)}${lg ? line(sportName + ' all time', a) : ''}
    </table>
    <div class="small" style="margin-top:6px">Beating the closing line means the odds moved toward the pick before the game. It's the best early sign the picks are good, because wins and losses take hundreds of picks to mean anything.</div>
    ${recent.length ? `<details style="margin-top:8px"><summary>Recent graded picks${lg ? ` (${esc(sportName)})` : ''}</summary><table><tr><th>Pick</th><th class="num">Final</th><th class="num">Result</th></tr>${recent.slice(0, 40).map((k) => `<tr><td>${esc(k.player)} ${k.side === 'Over' ? 'More' : 'Less'} ${k.line} ${esc(k.stat)}</td><td class="num">${k.value ?? '–'}</td><td class="num ${k.outcome === 'win' ? 'green' : k.outcome === 'loss' ? 'red' : ''}">${k.outcome === 'win' ? 'W' : k.outcome === 'loss' ? 'L' : 'P'}</td></tr>`).join('')}</table><div class="small" style="margin-top:4px">Final = what the player actually got in the game. W/L = whether the pick hit that line.</div></details>` : ''}
  </div>`;
}

// Record of the green/yellow game picks (total, spread, winner), graded from final scores. Follows the sport tab.
let gpOpen = null; // which Game picks record row is expanded
// All-time record per tier (every graded game pick since tracking started), following the sport tab.
function gameAllTime() {
  const G = D?.record?.games; if (!G?.allTime) return null;
  const out = {};
  for (const [k, v] of Object.entries(G.allTime)) {
    const [lg, mk, lb] = k.split('|'); if (!inLeague({ league: lg })) continue;
    const o = (out[`${mk}|${lb}`] ||= { w: 0, l: 0, p: 0 }); o.w += v.w; o.l += v.l; o.p += v.p;
  }
  return out;
}
function allTimeCard() {
  const A = gameAllTime(); if (!A) return '';
  const order = [['Winner', 'Strong favorite'], ['Total', 'Lean'], ['Spread', 'Lean'], ['Winner', 'Favored'], ['Total', 'Slight lean'], ['Spread', 'Slight lean'], ['Team Total', 'Slight lean']];
  const rows = order.filter(([mk, lb]) => A[`${mk}|${lb}`]).map(([mk, lb]) => { const t = A[`${mk}|${lb}`]; const won = t.w + t.l ? t.w / (t.w + t.l) : null;
    return `<tr><td>${mk} · ${tierLabel(lb)}</td><td class="num">${t.w}-${t.l}${t.p ? '-' + t.p : ''}</td><td class="num">${won == null ? '–' : pct(won)}</td></tr>`; });
  const tot = Object.values(A).reduce((o, t) => ({ w: o.w + t.w, l: o.l + t.l }), { w: 0, l: 0 });
  if (!rows.length) return '';
  return `<div class="card"><b>All-time record</b> <span class="small">since ${esc(new Date(D.record.games.since || Date.now()).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }))} · ${tot.w}-${tot.l} overall</span>
    <table style="margin-top:6px"><tr><th></th><th class="num">W-L</th><th class="num">Won</th></tr>${rows.join('')}</table></div>`;
}
// Finished game picks with ✓ hit / ✗ miss, newest first, grouped by day. Coin flips and toss-ups are left out.
function gameResultsList(max = 40) {
  const list = (D?.record?.games?.recent || []).filter(inLeague).filter((k) => tierOf(k.label)).slice(0, max);
  if (!list.length) return '<div class="small" style="margin:0 2px 8px">No finished game picks yet for this sport.</div>';
  let h = '', day = null;
  for (const k of list) {
    const d = new Date(k.start).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    if (d !== day) { h += `${day ? '</div>' : ''}<h3>${esc(d)}</h3><div class="card">`; day = d; }
    const res = k.outcome === 'win' ? '<b class="green">✓ Hit</b>' : k.outcome === 'loss' ? '<b class="red">✗ Miss</b>' : '<b>– Push</b>';
    h += `<div class="between" style="padding:6px 0;border-bottom:1px solid var(--line)"><div><div class="name">${esc(k.side)}</div><div class="small">${esc(k.market)} · ${tierLabel(k.label)} · ${esc(k.game)} · final ${esc(k.score)}</div></div><div style="text-align:right">${res}<div class="small">said ${pct(k.prob)}</div></div></div>`;
  }
  return h + '</div>';
}

function gameRecordCard() {
  const G = D?.record?.games;
  const title = '<h2>Game picks record</h2>';
  if (!G) return '';
  const mine = (k) => inLeague({ league: k.split('|')[0] });
  const rows = [];
  for (const [mk, labels] of [['Total', ['Lean', 'Slight lean']], ['Spread', ['Lean', 'Slight lean']], ['Team Total', ['Slight lean']], ['Winner', ['Strong favorite', 'Favored']]]) {
    for (const lb of labels) {
      const t = { w: 0, l: 0, p: 0, said: 0, n: 0 };
      for (const [k, v] of Object.entries(G.byGroup || {})) {
        const [, m, l] = k.split('|'); if (m !== mk || l !== lb || !mine(k)) continue;
        t.w += v.w; t.l += v.l; t.p += v.p; t.said += (v.said || 0) * (v.w + v.l + v.p); t.n += v.w + v.l + v.p;
      }
      if (!t.n) continue;
      const won = t.w + t.l ? t.w / (t.w + t.l) : null;
      const gk = `${mk}|${lb}`, open = gpOpen === gk;
      rows.push(`<tr class="gprow" data-gprow="${esc(gk)}" style="cursor:pointer"><td>${open ? '▾' : '▸'} ${mk} · ${tierLabel(lb)}</td><td class="num">${t.w}-${t.l}${t.p ? '-' + t.p : ''}</td><td class="num">${won == null ? '–' : pct(won)}</td><td class="num">${pct(t.said / t.n)}</td></tr>`);
      if (open) {
        const list = (G.recent || []).filter(inLeague).filter((k) => k.market === mk && k.label === lb);
        rows.push(`<tr><td colspan="4" style="padding:0 0 8px"><table class="small">${list.map((k) => `<tr><td>${esc(k.side)} <span class="small">${esc(k.game)} · ${new Date(k.start).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span></td><td class="num">${esc(k.score)}</td><td class="num">${pct(k.prob)}</td><td class="num ${k.outcome === 'win' ? 'green' : k.outcome === 'loss' ? 'red' : ''}">${k.outcome === 'win' ? 'W' : k.outcome === 'loss' ? 'L' : 'P'}</td></tr>`).join('') || '<tr><td>No picks in this group yet.</td></tr>'}</table></td></tr>`);
      }
    }
  }
  const recent = (G.recent || []).filter(inLeague).filter((k) => !/Coin flip|Toss-up/.test(k.label));
  if (!rows.length) return title + `<div class="note">Game picks are graded from final scores starting ${G.graded ? 'now' : 'today'}. ${G.pending ? `${G.pending} picks are waiting on games to finish.` : ''} Results show up here after the first games end.</div>`;
  return title + allTimeCard() + `<div class="card"><div class="small">The green, violet and yellow picks on the game cards, using the last pick before each game started. "Said" is the chance the app gave; over many games "Won" should land close to it. Tap a row to see every pick in it.</div>
    <table style="margin-top:8px"><tr><th></th><th class="num">W-L</th><th class="num">Won</th><th class="num">Said</th></tr>${rows.join('')}</table>
    ${recent.length ? `<details style="margin-top:8px"><summary>Recent graded game picks</summary><table><tr><th>Pick</th><th class="num">Final</th><th class="num">Result</th></tr>${recent.slice(0, 30).map((k) => `<tr><td>${esc(k.side)} <span class="small">${esc(k.game)}</span></td><td class="num">${esc(k.score)}</td><td class="num ${k.outcome === 'win' ? 'green' : k.outcome === 'loss' ? 'red' : ''}">${k.outcome === 'win' ? 'W' : k.outcome === 'loss' ? 'L' : 'P'}</td></tr>`).join('')}</table></details>` : ''}
  </div>`;
}

// Closing line value for bets tracked from the app: compares what you got with DraftKings' last price before the game.
let CLOSING = null, closingAt = 0;
function loadClosing() {
  if (Date.now() - closingAt < 5 * 60e3) return;
  closingAt = Date.now();
  fetch('data/closing.json?t=' + Date.now()).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) { CLOSING = j; if (S.tab === 'log') render(); } }).catch(() => {});
}
function devigN(arr) { // power method, same as the data job
  const q = arr.map((a) => impl(a)); if (q.some((x) => x == null)) return null;
  const sum = (k) => q.reduce((t, x) => t + x ** k, 0);
  if (sum(1) <= 1) { const t = sum(1); return q.map((x) => x / t); }
  let lo = 1, hi = 3; for (let i = 0; i < 50; i++) { const k = (lo + hi) / 2; if (sum(k) > 1) lo = k; else hi = k; }
  const k = (lo + hi) / 2, t = sum(k); return q.map((x) => x ** k / t);
}
function clvOf(b) {
  let r; try { r = b.ref ? JSON.parse(b.ref) : null; } catch { r = null; }
  if (!r || !CLOSING) return null;
  if (r.t === 'P') {
    const c = r.k && CLOSING[`P|${r.k}`]; if (!c) return null;
    const fo = overAt(c.fairOver, c.line, r.line, r.stat); if (fo == null) return null;
    const p = r.side === 'Over' ? fo : 1 - fo;
    // Sportsbook bet: value vs the closing fair price. PrizePicks: closing chance vs the chance when you picked.
    return r.price != null ? { v: p * decOdds(r.price) - 1, kind: 'ev', close: p, moved: c.line !== r.line ? c.line : null } : r.prob ? { v: p - r.prob, kind: 'pts', close: p, moved: c.line !== r.line ? c.line : null } : null;
  }
  if (r.t === 'G') {
    const c = CLOSING[`G|${r.gameId}`]; if (!c || r.price == null) return null;
    let p = null, moved = null;
    if (r.market === 'Moneyline') { const f = c.drawML != null ? devigN([c.awayML, c.homeML, c.drawML]) : devigN([c.awayML, c.homeML]); p = f ? f[r.i] : null; }
    else if (r.market === 'Spread') { const awayPt = c.homeSpread != null ? -c.homeSpread : null; if (awayPt === r.point) { const f = devigN([c.awaySpreadOdds, c.homeSpreadOdds]); p = f ? f[r.i] : null; } else moved = awayPt; }
    else if (r.market === 'Total') { if (c.total === r.point) { const f = devigN([c.overOdds, c.underOdds]); p = f ? f[r.i] : null; } else moved = c.total; }
    if (p == null) return moved != null ? { v: null, moved } : null;
    return { v: p * decOdds(r.price) - 1, kind: 'ev', close: p };
  }
  return null;
}
const clvTag = (c) => !c ? '' : c.v == null ? `<span class="tag">Closing line moved to ${c.moved}</span>` : `<span class="tag ${c.v > 0.001 ? 'good' : c.v < -0.001 ? 'bad' : ''}">${c.v > 0.001 ? 'Beat the close' : c.v < -0.001 ? 'Behind the close' : 'Even with the close'} ${c.v >= 0 ? '+' : ''}${(c.v * 100).toFixed(1)}%${c.kind === 'pts' ? ' pts' : ''}</span>`;

function viewLog() {
  loadClosing();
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
  </div>` + streakCard() + lockRecordCard() + badgesCard() + friendsCard() + appRecord() + gameRecordCard() + learnCard() + (() => {
    const cl = list.map(clvOf).filter((c) => c && c.v != null);
    if (!cl.length) return '';
    const beat = cl.filter((c) => c.v > 0.001).length, avg = cl.reduce((a, c) => a + c.v, 0) / cl.length;
    return `<h3>Closing line value (your tracked bets)</h3><div class="card"><div class="between"><div><b class="${beat / cl.length >= 0.5 ? 'green' : 'red'}">Beat the close on ${beat}/${cl.length}</b><div class="small">Average ${avg >= 0 ? '+' : ''}${(avg * 100).toFixed(1)}% vs DraftKings' last price before the game. Beating the close more often than not is the best sign your bets are sharp, even before results come in.</div></div></div></div>`;
  })() + `<h2>Your bets</h2>
  <div class="note" style="margin-top:10px"><b>Bankroll guide:</b> bet 0.5 to 2 units per entry based on the edge shown on each pick. Never more than 5% of your bankroll on one day's slate. If you drop 20%, cut your unit size until you're back.</div>
  <div class="row" style="gap:8px;margin:10px 0"><button class="primary" id="addBet">+ Log a bet</button><button class="ghost" id="exportBets">Back up</button><button class="ghost" id="importBets">Import / Restore</button></div>`;
  if (settled.length >= 2) {
    const seq = [...settled].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    let run = 0; const pts = seq.map((b) => (run += profit(b)));
    const lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), span = hi - lo || 1;
    const xy = pts.map((v, i) => `${(i / (pts.length - 1)) * 300},${66 - ((v - lo) / span) * 62}`).join(' ');
    const zero = 66 - ((0 - lo) / span) * 62;
    h += `<h3>Profit over time</h3><div class="card"><svg class="spark" viewBox="0 0 300 70" preserveAspectRatio="none"><line x1="0" x2="300" y1="${zero}" y2="${zero}" stroke="#2a2a2e" stroke-dasharray="4 4"/><polyline fill="none" stroke="${run >= 0 ? '#2ecc71' : '#ff5c5c'}" stroke-width="2" vector-effect="non-scaling-stroke" points="${xy}"/></svg><div class="small">${seq[0].date} to ${seq[seq.length - 1].date} · ${money(run)}</div></div>`;
  }
  if (settled.length) {
    h += `<h3>By sportsbook</h3><div class="card">${tbl(group((b) => b.book))}</div>`;
    h += `<h3>By sport</h3><div class="card">${tbl(group((b) => b.league))}</div>`;
    h += `<h3>By bet type</h3><div class="card">${tbl(group((b) => b.kind || 'Other'))}</div>`;
    const withEdge = settled.filter((b) => b.edge !== '' && b.edge != null);
    if (withEdge.length >= 5) h += `<h3>Did the edge work?</h3><div class="card">${tbl(group((b) => (Number(b.edge) > 0 ? 'Picks with an edge' : 'Picks without an edge')))}</div>`;
  }
  h += `<h3>History</h3>` + (list.map((b) => `<div class="card" data-edit="${b.id}"><div class="between"><div><div class="name">${esc(b.desc)}</div><div class="small">${esc(b.date)} · ${esc(b.book)} · ${esc(b.league)} · ${esc(b.kind || '')} · ${money(Number(b.stake))}</div>${clvTag(clvOf(b)) ? `<div style="margin-top:4px">${clvTag(clvOf(b))}</div>` : ''}</div>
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
// Only #scroll moves; the top bar and menu bar sit outside it (see style.css).
const scroller = $('#scroll');
function goTop() { scroller.scrollTop = 0; }
// The iPhone keyboard slides the whole page up and can leave it there. Once nobody is typing, put it back.
function settlePage() {
  if (document.activeElement?.matches('input:not([type=checkbox]), select, textarea')) return;
  if (scrollY || visualViewport?.offsetTop) window.scrollTo(0, 0);
}
const settleSoon = () => { setTimeout(settlePage, 50); setTimeout(settlePage, 400); };
addEventListener('focusout', settleSoon);
document.addEventListener('visibilitychange', settleSoon);
visualViewport?.addEventListener('resize', settleSoon);
// Re-drawing the page must not close player sections you opened.
function render() {
  const key = (d) => d.querySelector('summary')?.textContent.replace(/\d+ props.*$/, '').trim();
  const open = new Set($$('#view details[open]').map(key));
  renderView();
  if (open.size) $$('#view details').forEach((d) => { if (open.has(key(d))) d.open = true; });
  afterRender();
}
function renderView() {
  slipBar();
  const r = route();
  $$('#tabs button').forEach((b) => b.classList.toggle('on', r.game ? b.dataset.tab === 'games' : b.dataset.tab === S.tab));
  const soc = S.league === 'SOCCER' || SOCCER.has(S.league);
  $$('#leagueChips button').forEach((b) => b.classList.toggle('on', b.dataset.lg === S.league || (soc && b.dataset.lg === 'SOCCER')));
  $$('#soccerChips button').forEach((b) => b.classList.toggle('on', b.dataset.lg === S.league));
  $('#leagueChips').style.display = r.game ? 'none' : '';
  requestAnimationFrame(moveInk);
  $('#soccerChips').hidden = !soc || !!r.game;
  document.body.classList.toggle('ingame', !!r.game);
  document.body.classList.toggle('light', S.theme === 'light');
  if (!r.game && S.tab === 'log') { $('#view').innerHTML = viewLog(); return; }
  if (!D) { $('#view').innerHTML = '<div class="empty">Couldn\'t load data. Check back after the next update.</div>'; $('#updated').textContent = 'No data'; return; }
  const ago = Math.round((Date.now() - new Date(D.updated)) / 60000);
  if (D._cached || D._offline) { $('#updated').textContent = `${D._offline ? 'Offline · showing' : 'Updating… showing'} data from ${new Date(D.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`; } else
  $('#updated').textContent = `Updated ${ago < 1 ? 'just now' : ago < 60 ? ago + ' min ago' : Math.round(ago / 60) + ' hr ago'} · ${new Date(D.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  if (r.game) { $('#view').innerHTML = viewGame(r.game); return; }
  const v = { games: viewGames, best: viewBest, odds: viewOdds, players: viewPlayers }[S.tab] || viewGames;
  $('#view').innerHTML = v();
  if (S.tab === 'players') {
    const inp = $('#playerSearch');
    inp.addEventListener('input', () => { playerQuery = inp.value; const pos = inp.selectionStart; render(); const n = $('#playerSearch'); n.focus(); n.setSelectionRange(pos, pos); });
  }
}
function takeFriendLink() {
  const m = location.hash.match(/^#friend=(.+)$/); if (!m) return false;
  try {
    const f = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(m[1])))));
    if (f && f.n && f.id && f.id !== myId()) { const F = friends(); F[f.id] = f; saveFriends(F); setTimeout(() => { confetti(40); alertSoft(`🤝 Added ${f.n} to your leaderboard`); }, 300); }
  } catch { alertSoft('That friend link didn\'t work'); }
  history.replaceState(null, '', location.pathname); S.tab = 'log'; saveSettings(); return true;
}
window.addEventListener('hashchange', () => { if (takeFriendLink()) { render(); return; } if (route().game) gameSection = 'players'; animNext = true; render(); goTop(); liveTick(); });

// ---------- Fun extras: streaks, top pick, Lock of the Day, badges, share cards, live tracker, friends ----------
const dayStr = () => new Date().toLocaleDateString('en-CA');
// No price at all (NFL props on the free feed): a gray stats-only lean from the last 10 games. Not a pick, never recorded.
function statsLean(p) {
  const v = p.hits?.last10; if (!v || v.length < 5 || p.dk?.over != null || p.alt) return null;
  const line = lineOf(p), n = v.length, k = v.filter((x) => x > line).length;
  return k / n >= 0.7 ? { side: 'Over', k, n } : k / n <= 0.3 ? { side: 'Under', k: n - k, n } : { side: null, k, n };
}
function statsLeanTag(p) {
  const l = statsLean(p); if (!l) return '';
  return l.side ? ` <span class="tag slean" style="font-size:10px">Stats lean ${l.side === 'Over' ? 'MORE' : 'LESS'} · ${l.k}/${l.n} last games</span>` : ` <span class="tag slean" style="font-size:10px">Stats: no lean (${l.k}/${l.n} over)</span>`;
}
// Hot streak: games in a row (newest first) over or under today's line.
function streakOf(p) {
  const v = p.hits?.last10; if (!v?.length) return null;
  const line = lineOf(p); const side = v[0] > line ? 'Over' : v[0] < line ? 'Under' : null; if (!side) return null;
  let n = 0; for (const x of v) { if (side === 'Over' ? x > line : x < line) n++; else break; }
  return { n, side };
}
function flameTag(p) {
  const st = streakOf(p); if (!st || st.n < 4) return '';
  return ` <span class="tag flame" style="font-size:10px">🔥 ${st.n} straight ${st.side === 'Over' ? 'over' : 'under'}</span>`;
}
// Team colors: a stripe across the top of the card and a glow on each logo. Too-dark colors fall back to the alternate.
function teamHex(t) {
  const lum = (h) => { if (!/^[0-9a-f]{6}$/i.test(h || '')) return -1; const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const c of [t?.color, t?.altColor]) if (lum(c) > 45) return '#' + c;
  return null;
}
const teamVar = (t) => { const c = teamHex(t); return c ? `--c:${c}` : ''; };
const stripeVar = (g) => { const a = teamHex(g.away), h = teamHex(g.home); return a || h ? `--ca:${a || h};--ch:${h || a}` : ''; };
// The day's top pick (same as the first Best Bets pick): glows on its game card and in lists.
let topCache = null;
function topPick() {
  if (!D) return null;
  if (topCache?.d === D && topCache.l === S.league && topCache.n === slip.length) return topCache.p;
  const p = byEdge(starters((D.props || []).filter(inLeague).filter((q) => !q.live && !COLLEGE.has(q.league)))).find((q) => edgeOf(q).edge > 0) || null;
  topCache = { d: D, l: S.league, n: slip.length, p };
  return p;
}
const topPickId = () => { const p = topPick(); return p ? pid(p) : null; };
// Lock of the Day: one per sport, chosen by the data job (everyone sees the same one). It waits until every
// game on the slate has its data and the top pick holds steady, then never changes. Tap to flip it open.
const LOCK_ORDER = ['NBA', 'NFL', 'NHL', 'NCAAB', 'NCAAF', 'SOCCER'];
const LOCK_NAME = { NBA: 'NBA', NFL: 'NFL', NHL: 'NHL', NCAAB: 'CBB', NCAAF: 'CFB', SOCCER: 'Soccer' };
const lockSportOf = (lg) => (lg === 'SOCCER' || SOCCER.has(lg) ? 'SOCCER' : lg);
const opened = () => new Set(JSON.parse(localStorage.getItem('bf.lockOpen') || '[]'));
const tm12 = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function lockRec(sp) { const r = sp ? D?.locks?.record?.bySport?.[sp] : D?.locks?.record?.all; return r && r.w + r.l ? `Locks ${r.w}-${r.l}${r.p ? '-' + r.p : ''}` : ''; }
function lockFace(sp, L) {
  if (L.kind === 'prop') {
    const p = (D.props || []).find((q) => pid(q) === L.pid);
    return `${p ? headshot(p) : ''}<div style="flex:1;min-width:0"><div class="small">🔒 ${LOCK_NAME[sp]} LOCK OF THE DAY · ${esc(L.game)} · ${when({ start: L.start })}</div>
      <div class="lockpick">${esc(L.player)} <span class="${L.side === 'Over' ? 'green' : 'red'}">${L.side === 'Over' ? '▲ MORE' : '▼ LESS'} ${L.line}</span> ${esc(L.stat)}</div>
      <div class="small"><b class="green">${pct(L.prob)}</b> chance when it locked at ${tm12(L.at)}${lockRec(sp) ? ` · ${lockRec(sp)}` : ''}${L.result ? ` · <b class="${L.result.outcome === 'win' ? 'green' : L.result.outcome === 'loss' ? 'red' : ''}">${L.result.outcome === 'win' ? '✓ Hit' : L.result.outcome === 'loss' ? '✗ Miss' : L.result.outcome === 'push' ? 'Push' : 'Void'}${L.result.value != null ? ` (${esc(String(L.result.value))})` : ''}</b>` : ''}</div>
      ${p && available(p) && whyLine(p) ? `<div class="why">${esc(whyLine(p))}</div>` : ''}</div>
      ${p && available(p) ? `<button class="mini lockslip" data-pick="${esc(L.pid)}" data-side="${L.side}">${slipSide(L.pid) ? '✓ In slip' : '+ Slip'}</button>` : ''}`;
  }
  return `<div style="flex:1;min-width:0"><div class="small">🔒 ${LOCK_NAME[sp]} LOCK OF THE DAY · ${esc(LEAGUE_NAME[L.league] || L.league)} · ${when({ start: L.start })}</div>
    <div class="lockpick">${esc(L.game)}: <span class="green">${esc(L.market === 'Winner' ? `${L.side} to win` : L.side)}</span></div>
    <div class="small">${esc(L.label)} · <b class="green">${pct(L.prob)}</b> chance when it locked at ${tm12(L.at)}${lockRec(sp) ? ` · ${lockRec(sp)}` : ''}${L.result ? ` · <b class="${L.result.outcome === 'win' ? 'green' : L.result.outcome === 'loss' ? 'red' : ''}">${L.result.outcome === 'win' ? '✓ Hit' : L.result.outcome === 'loss' ? '✗ Miss' : L.result.outcome === 'push' ? 'Push' : 'Void'} ${esc(L.result.value || '')}</b>` : ''}</div></div>`;
}
function lockCard() {
  const T = D?.locks?.today || {};
  const sports = S.league === 'ALL' ? [] : [lockSportOf(S.league)].filter((sp) => T[sp]); // only on the sport's own tab
  const O = opened();
  return sports.map((sp) => {
    const x = T[sp];
    if (x.pending) {
      const P = x.pending;
      return `<div class="lock waiting"><div class="lockface front static"><div class="lockicon">⏳</div><b>${LOCK_NAME[sp]} LOCK OF THE DAY</b><span class="small">Locks in once every game's data is in and the pick holds steady, by ${tm12(P.locksBy)} at the latest.${P.ready ? ' All data in, checking it holds…' : ''}</span>${lockRec(sp) ? `<span class="small">${lockRec(sp)}</span>` : ''}</div></div>`;
    }
    const L = x.lock;
    return `<div class="lock ${O.has(L.key) ? 'flipped' : ''}" data-lock="${esc(L.key)}" data-lockgame="${esc(L.gameId)}" data-lockpid="${esc(L.pid || '')}"><div class="lockin">
      <div class="lockface front"><div class="lockicon">🔒</div><b>${LOCK_NAME[sp]} LOCK OF THE DAY</b><span class="small">Locked at ${tm12(L.at)} · tap to reveal</span></div>
      <div class="lockface back">${lockFace(sp, L)}</div></div></div>`;
  }).join('');
}
function revealLock(el) {
  const O = opened(); const k = el.dataset.lock;
  if (O.has(k)) { if (el.dataset.lockpid) openProps.add(el.dataset.lockpid); location.hash = `#game/${encodeURIComponent(el.dataset.lockgame)}`; return; }
  O.add(k); localStorage.setItem('bf.lockOpen', JSON.stringify([...O].slice(-60)));
  el.classList.add('flipped'); buzz([15, 50, 25]);
  setTimeout(() => confetti(50), 350);
}
// Lock of the Day record (My Bets): all-time, by sport, and every lock.
function lockRecordCard() {
  const R = D?.locks?.record; if (!R) return '';
  const row = (name, r) => r && (r.w + r.l + r.p) ? `<tr><td>${esc(name)}</td><td class="num">${r.w}-${r.l}${r.p ? '-' + r.p : ''}</td><td class="num ${r.w / Math.max(1, r.w + r.l) >= 0.5 ? 'green' : 'red'}">${r.w + r.l ? Math.round((r.w / (r.w + r.l)) * 100) + '%' : '–'}</td></tr>` : '';
  const list = (R.recent || []).filter((L) => S.league === 'ALL' || L.sport === lockSportOf(S.league)).slice(0, 20);
  return `<h3>🔒 Lock of the Day record</h3><div class="card"><table><tr><th>Sport</th><th class="num">W-L</th><th class="num">Won</th></tr>${row('All sports', R.all)}${LOCK_ORDER.map((sp) => row(LOCK_NAME[sp], R.bySport?.[sp])).join('')}</table>
    ${!(R.all.w + R.all.l + R.all.p) ? `<div class="small" style="margin-top:6px">The first locks are being graded. ${R.all.pending ? `${R.all.pending} pending.` : ''}</div>` : ''}
    ${list.length ? `<details style="margin-top:8px"><summary>Every lock</summary><table class="small">${list.map((L) => `<tr><td>${esc(LOCK_NAME[L.sport])} · ${new Date(L.start).toLocaleDateString([], { month: 'short', day: 'numeric' })}</td><td>${esc(L.kind === 'prop' ? `${L.player} ${L.side === 'Over' ? 'MORE' : 'LESS'} ${L.line} ${L.stat}` : `${L.game}: ${L.side}`)}</td><td class="num ${L.result?.outcome === 'win' ? 'green' : L.result?.outcome === 'loss' ? 'red' : ''}">${!L.result ? 'Pending' : L.result.outcome === 'win' ? '✓ W' : L.result.outcome === 'loss' ? '✗ L' : L.result.outcome === 'push' ? 'P' : 'Void'}</td></tr>`).join('')}</table></details>` : ''}</div>`;
}
// Your win streak from My Bets (pushes don't break it).
function myStreak() {
  const done = bets.filter((b) => b.result === 'win' || b.result === 'loss').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  if (!done.length) return null;
  const r = done[0].result; let n = 0; for (const b of done) { if (b.result === r) n++; else break; }
  let best = 0, run = 0; for (const b of [...done].reverse()) { run = b.result === 'win' ? run + 1 : 0; best = Math.max(best, run); }
  return { r, n, best };
}
function streakCard() {
  const st = myStreak(); if (!st) return '';
  const hot = st.r === 'win' && st.n >= 2;
  return `<div class="card streak ${hot ? 'hot' : ''}"><div class="between"><div><div class="small">Your streak</div><div class="big ${st.r === 'win' ? 'green' : 'red'}">${hot ? '🔥 ' : ''}${st.r === 'win' ? 'W' : 'L'}${st.n}</div></div><div style="text-align:right"><div class="small">Best win streak</div><div class="big">${st.best}</div></div></div></div>`;
}
// Badges from your logged bets.
const BADGES = [
  ['first', '✅', 'First W', 'Win a logged bet'],
  ['heater', '🔥', 'Heater', '3 wins in a row'],
  ['five', '🏆', '5 straight wins', '5 wins in a row'],
  ['upset', '🐶', 'Called the upset', 'Win a bet at +150 or longer'],
  ['long', '🚀', 'Long shot', 'Win a bet at +300 or longer'],
  ['grind', '📒', 'Grinder', 'Log 10 bets'],
  ['regular', '🗓️', 'Regular', 'Log 50 bets'],
  ['green', '💵', 'In the green', 'Be up money after 10+ settled bets'],
  ['sharp', '🎯', 'Sharp', 'Win 5 bets logged with a +3% edge'],
];
function earnedBadges() {
  const done = bets.filter((b) => b.result === 'win' || b.result === 'loss');
  const wins = done.filter((b) => b.result === 'win');
  const mult = (b) => (Number(b.toWin) || 0) / (Number(b.stake) || 1);
  const st = myStreak();
  const has = {
    first: wins.length >= 1, heater: (st?.best || 0) >= 3, five: (st?.best || 0) >= 5,
    upset: wins.some((b) => mult(b) >= 2.5), long: wins.some((b) => mult(b) >= 4),
    grind: bets.length >= 10, regular: bets.length >= 50,
    green: done.length >= 10 && done.reduce((t, b) => t + profit(b), 0) > 0,
    sharp: wins.filter((b) => Number(b.edge) >= 3).length >= 5,
  };
  return new Set(BADGES.map(([k]) => k).filter((k) => has[k]));
}
function badgesCard() {
  const got = earnedBadges();
  return `<h3>Badges (${got.size}/${BADGES.length})</h3><div class="badges">${BADGES.map(([k, ic, name, how]) => `<div class="badge ${got.has(k) ? 'got' : ''}"><span class="bic">${got.has(k) ? ic : '🔒'}</span><b>${esc(name)}</b><small>${esc(how)}</small></div>`).join('')}</div>`;
}
function checkBadges() {
  const got = earnedBadges(); const seen = new Set(JSON.parse(localStorage.getItem('bf.badges') || '[]'));
  const fresh = [...got].filter((k) => !seen.has(k));
  if (!fresh.length) return;
  localStorage.setItem('bf.badges', JSON.stringify([...got]));
  const b = BADGES.find(([k]) => k === fresh[0]);
  setTimeout(() => { confetti(); buzz([20, 60, 20]); alertSoft(`🏅 Badge unlocked: ${b[2]}${fresh.length > 1 ? ` (+${fresh.length - 1} more)` : ''}`); }, 300);
}
// Friends leaderboard: no accounts. You send a link with your record; opening a friend's link adds them.
const myId = () => { if (!S.uid) { S.uid = Math.random().toString(36).slice(2, 10); saveSettings(); } return S.uid; };
const friends = () => JSON.parse(localStorage.getItem('bf.friends') || '{}');
const saveFriends = (F) => localStorage.setItem('bf.friends', JSON.stringify(F));
function myRecord() {
  const wk = Date.now() - 7 * 86400e3;
  const done = bets.filter((b) => b.result === 'win' || b.result === 'loss');
  const week = done.filter((b) => new Date(b.date) >= wk);
  const st = myStreak();
  return { id: myId(), n: S.name || 'Me', w: week.filter((b) => b.result === 'win').length, l: week.filter((b) => b.result === 'loss').length,
    tw: done.filter((b) => b.result === 'win').length, tl: done.filter((b) => b.result === 'loss').length,
    pl: Math.round(week.reduce((t, b) => t + profit(b), 0)), s: st ? `${st.r === 'win' ? 'W' : 'L'}${st.n}` : '', at: Date.now() };
}
function friendsCard() {
  const me = myRecord();
  const F = Object.values(friends()).map((f) => ({ ...f, stale: Date.now() - f.at > 7 * 86400e3 }));
  const all = [{ ...me, me: true }, ...F].sort((a, b) => (b.w - b.l) - (a.w - a.l) || b.w - a.w);
  const medal = ['🥇', '🥈', '🥉'];
  return `<h3>Friends leaderboard (this week)</h3><div class="card">
    <table><tr><th></th><th>Name</th><th class="num">W-L</th><th class="num">Streak</th><th></th></tr>${all.map((r, i) => `<tr class="${r.me ? 'meRow' : ''}"><td>${medal[i] || i + 1}</td><td>${esc(r.n)}${r.me ? ' <span class="small">(you)</span>' : ''}<div class="small">${r.me ? 'now' : `sent ${ago(new Date(r.at).toISOString())}`}${r.stale ? ' · old' : ''}</div></td><td class="num">${r.w}-${r.l}</td><td class="num">${r.s && r.s[0] === 'W' && +r.s.slice(1) >= 2 ? '🔥' : ''}${esc(r.s || '–')}</td><td>${r.me ? '' : `<button class="mini" data-unfriend="${esc(r.id)}" aria-label="Remove">✕</button>`}</td></tr>`).join('')}</table>
    <div class="row" style="margin-top:10px;gap:8px"><input id="myName" placeholder="Your name" value="${esc(S.name || '')}" maxlength="20" style="flex:1"><button class="primary" id="shareRecord">Send my record</button></div>
    <div class="small" style="margin-top:6px">Records come from bets logged in My Bets. Text your link to friends; when they open it you show up on their board, and they send theirs back. Send it again any time to update your spot. No accounts, nothing stored online.</div></div>`;
}
function shareRecord() {
  if (!S.name) { alertSoft('Add your name first'); $('#myName')?.focus(); return; }
  const code = encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(myRecord())))));
  const url = `${location.origin}${location.pathname}#friend=${code}`;
  const r = myRecord(); const text = `${r.n} is ${r.w}-${r.l} this week on Bet Finder. Tap to add me to your leaderboard:`;
  if (navigator.share) navigator.share({ title: 'Bet Finder leaderboard', text, url }).catch(() => {}); else navigator.clipboard?.writeText(`${text} ${url}`).then(() => alertSoft('Link copied'));
}
// Live tracker: the player's stat so far from ESPN's box score, against the line.
const LIVE_COLS = {
  pts: [['points']], reb: [['rebounds', 'totalRebounds']], ast: [['assists']],
  pra: [['points'], ['rebounds', 'totalRebounds'], ['assists']], pr: [['points'], ['rebounds', 'totalRebounds']],
  pa: [['points'], ['assists']], ra: [['rebounds', 'totalRebounds'], ['assists']],
  threes: [['threePointFieldGoalsMade-threePointFieldGoalsAttempted', 'threePointFieldGoalsMade']],
  stl: [['steals']], blk: [['blocks']], stocks: [['blocks'], ['steals']], tov: [['turnovers']],
  pass_yds: [['passingYards']], pass_td: [['passingTouchdowns']], pass_att: [['completions/passingAttempts', 'passingAttempts']],
  pass_cmp: [['completions/passingAttempts', 'completions']], ints: [['interceptions']],
  rush_yds: [['rushingYards']], rush_att: [['rushingAttempts']], rec_yds: [['receivingYards']], rec: [['receptions']],
  rush_rec_yds: [['rushingYards'], ['receivingYards']],
  sog: [['shotsTotal', 'shots', 'shotsOnGoal']], saves: [['saves']], goals: [['goals']], hits: [['hits']], nhl_blk: [['blockedShots']],
};
function readBox(g, box) {
  if (!box?.players) return;
  const raw = {};
  for (const team of box.players) for (const cat of team.statistics || []) {
    const keys = cat.keys || cat.names || [];
    for (const a of cat.athletes || []) {
      const id = a.athlete?.id; if (!id || !a.stats?.length) continue;
      const r = (raw[id] ||= {});
      keys.forEach((k, i) => { if (r[k] == null) r[k] = a.stats[i]; });
    }
  }
  const out = {};
  for (const [id, r] of Object.entries(raw)) {
    const row = {};
    for (const [code, parts] of Object.entries(LIVE_COLS)) {
      let sum = 0, ok = true;
      for (const opts of parts) {
        let v = null;
        for (const n of opts) { if (r[n] == null) continue; let t = String(r[n]); if (n.includes('-') || n.includes('/')) t = t.split(/[-/]/)[n.startsWith('completions/') && opts[0] === n && code === 'pass_att' ? 1 : 0]; const x = parseFloat(t); if (Number.isFinite(x)) { v = x; break; } }
        if (v == null) { ok = false; break; } sum += v;
      }
      if (ok) row[code] = sum;
    }
    out[id] = row;
  }
  if (Object.keys(out).length) g.box = out;
}
function trackerHtml(p) {
  const g = gameById(p.gameId); if (!g || g.state !== 'in') return '';
  const v = g.box?.[p.athleteId]?.[p.stat]; if (v == null) return '';
  const line = lineOf(p); const e = edgeOf(p); const side = slipSide(pid(p)) && slipSide(pid(p)) !== 'auto' ? slipSide(pid(p)) : e?.side || 'Over';
  const max = Math.max(line * 1.35, v, 1); const w = Math.min(100, (v / max) * 100), lx = (line / max) * 100;
  const over = v > line;
  const msg = over ? (side === 'Over' ? '<b class="green">✓ MORE hit</b>' : '<b class="red">✗ LESS busted</b>') : `${side === 'Over' ? `needs ${+(Math.floor(line) + 1 - v).toFixed(1)} more` : `${+(line - v).toFixed(1)} to spare`}`;
  return `<div class="track"><div class="tbar"><i class="${over ? (side === 'Over' ? 'ok' : 'bad') : ''}" style="width:${w}%"></i><b style="left:${lx}%"></b></div><span class="small" data-k="trk|${esc(pid(p))}">Now <b>${v}</b> / ${line} · ${msg}</span></div>`;
}
// Share cards: draw the pick or slip on a canvas and share it as a picture.
function cardCanvas(h) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = h; const x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 1080, h); bg.addColorStop(0, '#05110b'); bg.addColorStop(1, '#000000'); x.fillStyle = bg; x.fillRect(0, 0, 1080, h);
  const glow = x.createRadialGradient(900, 120, 10, 900, 120, 600); glow.addColorStop(0, 'rgba(34,216,143,.35)'); glow.addColorStop(1, 'rgba(34,216,143,0)'); x.fillStyle = glow; x.fillRect(0, 0, 1080, h);
  x.fillStyle = '#22d88f'; x.fillRect(0, 0, 1080, 14);
  x.font = '900 44px -apple-system, Segoe UI, Roboto, sans-serif'; x.fillStyle = '#22d88f'; x.fillText('BET FINDER', 70, 110);
  x.font = '600 30px -apple-system, Segoe UI, Roboto, sans-serif'; x.fillStyle = '#9aa1ad'; x.fillText(new Date().toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }), 70, 155);
  return [c, x];
}
async function shareCanvas(c, name, text) {
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) { navigator.share({ files: [file], text }).catch(() => {}); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); alertSoft('📸 Image saved');
}
function fitText(x, t, maxW, size, weight = 800) { let s0 = size; do { x.font = `${weight} ${s0}px -apple-system, Segoe UI, Roboto, sans-serif`; s0 -= 2; } while (x.measureText(t).width > maxW && s0 > 20); }
function sharePickImage(id) {
  const p = (D?.props || []).find((q) => pid(q) === id); const e = p && edgeOf(p); if (!p || !e) return false;
  const [c, x] = cardCanvas(1350); const g = gameById(p.gameId); const st = streakOf(p);
  x.fillStyle = '#fff'; fitText(x, p.player, 940, 92); x.fillText(p.player, 70, 330);
  x.font = '600 38px -apple-system, Segoe UI, Roboto, sans-serif'; x.fillStyle = '#9aa1ad'; x.fillText(`${p.team || ''}${p.opp ? ' vs ' + p.opp : ''}${g ? ' · ' + when(g) : ''}`, 70, 390);
  x.fillStyle = e.side === 'Over' ? '#22d88f' : '#ff6170'; fitText(x, `${e.side === 'Over' ? '▲ MORE' : '▼ LESS'} ${e.line} ${p.statLabel}`, 940, 76); x.fillText(`${e.side === 'Over' ? '▲ MORE' : '▼ LESS'} ${e.line} ${p.statLabel}`, 70, 520);
  x.font = '900 210px -apple-system, Segoe UI, Roboto, sans-serif'; x.fillStyle = '#fff'; x.fillText(pct(e.prob), 60, 780);
  x.font = '700 40px -apple-system, Segoe UI, Roboto, sans-serif'; x.fillStyle = '#9aa1ad'; x.fillText(`chance · ${e.edge >= 0 ? '+' : ''}${(e.edge * 100).toFixed(1)}% edge${st && st.n >= 3 ? ` · 🔥 ${st.n} straight ${st.side === 'Over' ? 'over' : 'under'}` : ''}`, 70, 850);
  const vals = [...(p.hits?.last10 || [])].reverse(); const line = lineOf(p);
  if (vals.length) {
    const max = Math.max(...vals, line) || 1, bw = 940 / vals.length;
    x.font = '700 30px -apple-system, Segoe UI, Roboto, sans-serif'; x.fillStyle = '#9aa1ad'; x.fillText(`Last ${vals.length} games (green = over ${line})`, 70, 950);
    vals.forEach((v, i) => { const hgt = Math.max(8, (v / max) * 260); x.fillStyle = v > line ? '#22d88f' : '#ff6170'; x.fillRect(70 + i * bw + 6, 1250 - hgt, bw - 12, hgt); });
    const ly = 1250 - (line / max) * 260; x.fillStyle = '#ffc24b'; x.fillRect(70, ly - 2, 940, 4);
  }
  shareCanvas(c, 'bet-finder-pick.png', `${p.player} ${e.side === 'Over' ? 'More' : 'Less'} ${e.line} ${p.statLabel} · ${location.origin}${location.pathname}`);
  return true;
}
function shareSlipImage() {
  const picks = slip.map((s0) => { const p = (D?.props || []).find((q) => pid(q) === slipId(s0)); if (!p) return null; const sd = s0.split('#')[1]; return { p, side: sd && sd !== 'auto' ? sd : edgeOf(p)?.side || 'Over' }; }).filter(Boolean);
  if (!picks.length) return;
  const [c, x] = cardCanvas(330 + picks.length * 170 + 200);
  x.font = '900 64px -apple-system, Segoe UI, Roboto, sans-serif'; x.fillStyle = '#fff'; x.fillText(`My ${picks.length}-pick slip`, 70, 270);
  picks.forEach(({ p, side }, i) => {
    const y = 330 + i * 170; const pr = probFor(p, side);
    x.fillStyle = 'rgba(255,255,255,.06)'; x.fillRect(60, y, 960, 150);
    x.fillStyle = side === 'Over' ? '#22d88f' : '#ff6170'; x.fillRect(60, y, 10, 150);
    x.fillStyle = '#fff'; fitText(x, p.player, 620, 48); x.fillText(p.player, 100, y + 62);
    x.font = '700 36px -apple-system, Segoe UI, Roboto, sans-serif'; x.fillStyle = side === 'Over' ? '#22d88f' : '#ff6170'; x.fillText(`${side === 'Over' ? '▲ MORE' : '▼ LESS'} ${lineOf(p)} ${p.statLabel}`, 100, y + 118);
    x.font = '900 64px -apple-system, Segoe UI, Roboto, sans-serif'; x.fillStyle = '#fff'; const t = pr != null ? pct(pr) : '–'; x.fillText(t, 1000 - x.measureText(t).width, y + 98);
  });
  const d = hitDist(picks.map((q) => probFor(q.p, q.side) ?? 0.5));
  x.font = '700 40px -apple-system, Segoe UI, Roboto, sans-serif'; x.fillStyle = '#ffc24b'; x.fillText(`Chance all ${picks.length} hit: ${pct(d[picks.length], 1)}`, 70, 330 + picks.length * 170 + 90);
  shareCanvas(c, 'bet-finder-slip.png', `My slip from Bet Finder · ${location.origin}${location.pathname}`);
}

// ---------- Motion: page entrances, line-move flashes, pops and celebrations ----------
// Everything here turns off when the phone is set to reduce motion.
const RM = matchMedia('(prefers-reduced-motion: reduce)');
let animNext = true, justOpened = null, justPicked = null;
const prevVals = new Map();
const buzz = (ms) => { try { if (!RM.matches && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); } catch { /* no vibration on this phone */ } };
const numOf = (t) => { const m = String(t).replace(/PK/, '0').match(/[+-]?\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
function afterRender() {
  const v = $('#view');
  if (animNext && !RM.matches) {
    v.classList.remove('enter', 'gopen'); void v.offsetWidth;
    v.classList.add('enter'); if (document.body.classList.contains('ingame')) v.classList.add('gopen');
    clearTimeout(afterRender.t); afterRender.t = setTimeout(() => v.classList.remove('enter', 'gopen'), 1100);
  }
  animNext = false;
  if (justOpened) { v.querySelector(`[data-open="${CSS.escape(justOpened)}"] + .pexpand`)?.classList.add('pop'); justOpened = null; }
  if (justPicked) {
    v.querySelector(`[data-pick="${CSS.escape(justPicked[0])}"][data-side="${justPicked[1]}"]`)?.classList.add('popped');
    const bar = $('#slipbar'); if (bar) { bar.classList.remove('bump'); void bar.offsetWidth; bar.classList.add('bump'); }
    justPicked = null;
  }
  // A price or chance that changed since the last screen: flash green with ▲ when it went up, red with ▼ when it went down.
  for (const el of v.querySelectorAll('[data-k]')) {
    const k = el.dataset.k, t = el.textContent.trim(), was = prevVals.get(k);
    prevVals.set(k, t);
    if (was == null || was === t) continue;
    const a = numOf(was), b = numOf(t); if (a == null || b == null || a === b) continue;
    el.classList.add(b > a ? 'flash-up' : 'flash-down');
    el.insertAdjacentHTML('beforeend', `<i class="mv" aria-label="${b > a ? 'moved up' : 'moved down'}">${b > a ? '▲' : '▼'}</i>`);
  }
  celebrate();
  if (S.tab === 'log' && !route().game) checkBadges();
}
// Sliding underline under the sport tabs.
function moveInk() {
  const box = $('#leagueChips'); if (!box) return;
  let ink = box.querySelector('.ink'); if (!ink) { ink = document.createElement('span'); ink.className = 'ink'; box.appendChild(ink); }
  const on = box.querySelector('button.on'); if (!on || !on.offsetWidth) { ink.style.opacity = 0; return; }
  ink.style.opacity = 1; ink.style.width = `${on.offsetWidth - 16}px`; ink.style.transform = `translateX(${on.offsetLeft + 8}px)`;
}
addEventListener('resize', moveInk);
function skeleton() {
  return '<div class="skel sk1"></div>'.repeat(1) + Array.from({ length: 5 }, () => '<div class="skel"><i></i><i></i><i></i></div>').join('');
}
// Confetti burst (green, amber, violet, white: no blue), squares and dots.
function confetti(n = 90) {
  if (RM.matches) return;
  const box = document.createElement('div'); box.className = 'confetti-box';
  const cols = ['#22d88f', '#ffc24b', '#a68bff', '#ffffff', '#22d88f'];
  for (let i = 0; i < n; i++) {
    const c = document.createElement('i');
    c.style.left = `${Math.random() * 100}%`;
    c.style.background = cols[i % cols.length];
    c.style.setProperty('--x', `${(Math.random() - 0.5) * 160}px`);
    c.style.setProperty('--r', `${(Math.random() - 0.5) * 1080}deg`);
    c.style.setProperty('--d', `${1.4 + Math.random() * 1.2}s`);
    c.style.animationDelay = `${Math.random() * 0.25}s`;
    if (i % 3 === 0) c.style.borderRadius = '50%';
    box.appendChild(c);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3200);
}
// Daily record pop-up: the first time you open the app each day, yesterday's results (win or lose).
function recapData(yd) {
  const props = (D.record?.recent || []).filter((k) => new Date(k.start).toLocaleDateString('en-CA') === yd && inLeague(k));
  const games = (D.record?.games?.recent || []).filter((k) => new Date(k.start).toLocaleDateString('en-CA') === yd && inLeague(k) && !/Coin flip|Toss-up/.test(k.label || ''));
  const wl = (l) => ({ w: l.filter((k) => k.outcome === 'win').length, l: l.filter((k) => k.outcome === 'loss').length });
  const byLg = {}; for (const k of [...props, ...games]) { const o = (byLg[k.league] ||= { w: 0, l: 0 }); if (k.outcome === 'win') o.w++; else if (k.outcome === 'loss') o.l++; }
  const hits = props.filter((k) => k.outcome === 'win').sort((a, b) => (b.value - b.line) / Math.max(1, b.line) - (a.value - a.line) / Math.max(1, a.line)).slice(0, 3);
  return { props: wl(props), games: wl(games), byLg, hits, n: props.length + games.length };
}
function celebrate() {
  // Once per sport tab per day: All, NBA, NFL, NHL, college and soccer each get their own pop-up.
  if (!D?.record || S.tab === 'log' || route().game || document.querySelector('dialog[open]')) return;
  const yd = new Date(Date.now() - 86400e3).toLocaleDateString('en-CA');
  let seen; try { seen = JSON.parse(localStorage.getItem('bf.recap') || '{}'); } catch { seen = {}; }
  if (typeof seen !== 'object' || seen.day !== yd) seen = { day: yd, tabs: [] };
  if (seen.tabs.includes(S.league)) return;
  const R = recapData(yd);
  seen.tabs.push(S.league); localStorage.setItem('bf.recap', JSON.stringify(seen));
  if (!R.n) return;
  const pctOf = (x) => (x.w + x.l ? Math.round((x.w / (x.w + x.l)) * 100) : 0);
  const good = (x) => x.w + x.l && x.w / (x.w + x.l) >= 0.542;
  const line = (label, x) => x.w + x.l ? `<div class="rcrow"><span>${label}</span><b class="${good(x) ? 'green' : 'red'}">${good(x) ? '✓' : '✗'} ${x.w}-${x.l}</b><span class="small">${pctOf(x)}%</span></div>` : '';
  const win = (R.props.w + R.games.w) > (R.props.l + R.games.l);
  let dlg = $('#recap'); if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'recap'; dlg.className = 'sheet recap'; document.body.appendChild(dlg); dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-rclose]')) dlg.close(); if (e.target.closest('[data-rlog]')) { dlg.close(); S.tab = 'log'; saveSettings(); animNext = true; render(); goTop(); } }); }
  dlg.innerHTML = `<div class="grab"></div><div class="rchead">${win ? '🎉' : '📊'} ${S.league === 'ALL' ? '' : esc(S.league === 'SOCCER' ? 'Soccer' : LEAGUE_NAME[S.league] || S.league) + ' · '}Yesterday's record</div>
    <div class="small" style="text-align:center;margin-bottom:10px">${new Date(Date.now() - 86400e3).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}${S.league !== 'ALL' ? ` · ${esc(LEAGUE_NAME[S.league] || S.league)}` : ''}</div>
    <div class="card">${line('Player picks', R.props)}${line('Game picks', R.games)}</div>
    ${Object.keys(R.byLg).length > 1 ? `<h3>By sport</h3><div class="card">${Object.entries(R.byLg).map(([lg, x]) => line(esc(LEAGUE_NAME[lg] || lg), x)).join('')}</div>` : ''}
    ${R.hits.length ? `<h3>Best hits</h3><div class="card">${R.hits.map((k) => `<div class="rcrow"><span>✓ ${esc(k.player)} ${k.side === 'Over' ? 'MORE' : 'LESS'} ${k.line} ${esc(k.stat)}</span><b class="green">${k.value ?? ''}</b></div>`).join('')}</div>` : ''}
    <div class="small" style="margin:8px 2px">${win ? 'Winning day. Keep the units steady.' : 'Losing day. It happens; the long-run record is what counts, so keep unit sizes the same.'}</div>
    <div class="row" style="gap:8px;margin-top:6px"><button class="primary" data-rlog style="flex:1">Full record</button><button class="ghost" data-rclose style="flex:1">Close</button></div>`;
  setTimeout(() => { if (document.querySelector('dialog[open]')) return; dlg.showModal(); if (win) { confetti(); buzz([20, 60, 20]); } }, 600);
}
// Pull down from the top to refresh.
(() => {
  const ptr = document.createElement('div'); ptr.id = 'ptr'; ptr.innerHTML = '<span>↻</span>'; document.body.appendChild(ptr);
  let y0 = null, dy = 0, busy = false;
  addEventListener('touchstart', (e) => { y0 = !busy && scroller.scrollTop <= 0 && !document.querySelector('dialog[open]') ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    if (scroller.scrollTop > 0) { y0 = null; ptr.style.transform = ''; return; }
    dy = Math.max(0, e.touches[0].clientY - y0);
    const d = Math.min(dy, 130);
    ptr.style.transform = `translate(-50%, ${d * 0.9 - 60}px) rotate(${d * 3}deg)`;
    if (!ptr.classList.contains('ready') && dy > 85) buzz(10);
    ptr.classList.toggle('ready', dy > 85);
  }, { passive: true });
  addEventListener('touchend', async () => {
    if (y0 == null) return; y0 = null;
    if (dy > 85) {
      busy = true; ptr.classList.add('spin'); ptr.style.transform = 'translate(-50%, 30px)';
      await load(); busy = false; alertSoft('✓ Up to date');
    }
    ptr.classList.remove('ready', 'spin'); ptr.style.transform = ''; dy = 0;
  });
})();

// ---------- Events ----------
$('#slipbar').addEventListener('click', openSlip);
$('#slipSheet').addEventListener('click', (e) => {
  if (e.target === $('#slipSheet') || e.target.closest('#closeSlip')) { $('#slipSheet').close(); return; }
  const pk = e.target.closest('[data-pick]');
  if (pk) { toggleSlip(pk.dataset.pick, pk.dataset.side); render(); $('#slipBody').innerHTML = viewSlip(D?.props || []); if (!slip.length) $('#slipSheet').close(); return; }
  if (e.target.closest('#shareSlip')) { shareSlipImage(); return; }
  if (e.target.closest('#clearSlip')) { slip = []; saveSlip(); render(); $('#slipSheet').close(); }
});
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; document.activeElement?.blur(); animNext = true; buzz(8); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); S.tab = b.dataset.tab; saveSettings(); if (location.hash) location.hash = ''; render(); goTop(); });
$('#leagueChips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; animNext = true; buzz(8); S.league = b.dataset.lg; saveSettings(); render(); });
$('#soccerChips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; animNext = true; S.league = b.dataset.lg; saveSettings(); render(); });
$('#view').addEventListener('change', (e) => { if (e.target.id === 'myName') { S.name = e.target.value.trim().slice(0, 20); saveSettings(); render(); } });
$('#view').addEventListener('click', (e) => {
  if (e.target.closest('.seg button, [data-goto]')) animNext = true;
  const pk = e.target.closest('[data-pick]');
  if (pk) { e.preventDefault(); e.stopPropagation(); toggleSlip(pk.dataset.pick, pk.dataset.side); const added = slipSide(pk.dataset.pick) != null; justPicked = added ? [pk.dataset.pick, pk.dataset.side] : null; buzz(added ? [12, 40, 18] : 8); render(); return; }
  const fv = e.target.closest('[data-fav]');
  if (fv) { e.preventDefault(); e.stopPropagation(); const k = fv.dataset.fav; favs.has(k) ? favs.delete(k) : favs.add(k); saveFavs(); render(); return; }
  const lk = e.target.closest('[data-lock]'); if (lk) { revealLock(lk); return; }
  if (e.target.closest('#shareRecord')) { shareRecord(); return; }
  const fr = e.target.closest('[data-unfriend]'); if (fr) { const F = friends(); delete F[fr.dataset.unfriend]; saveFriends(F); render(); return; }
  const qb = e.target.closest('[data-q]'); if (qb) { playerQuery = qb.dataset.q; render(); return; }
  const gr = e.target.closest('[data-gprow]'); if (gr) { gpOpen = gpOpen === gr.dataset.gprow ? null : gr.dataset.gprow; render(); return; }
  const gs = e.target.closest('[data-gsec]'); if (gs) { gameSection = gs.dataset.gsec; render(); return; }
  const go = e.target.closest('[data-goto]'); if (go) { const [tab, sub] = go.dataset.goto.split(':'); S.tab = tab; if (tab === 'odds' && sub) oddsSec = sub; if (tab === 'best' && sub) bestCat = sub; saveSettings(); if (location.hash) location.hash = ''; render(); goTop(); return; }
  const sp = e.target.closest('[data-sharepick]'); if (sp && sharePickImage(sp.dataset.sharepick)) return; if (sp) { const p = (D.props || []).find((q) => pid(q) === sp.dataset.sharepick); const pe = p && edgeOf(p); if (p && pe) { const txt = `${p.player} ${pe.side === 'Over' ? 'More' : 'Less'} ${pe.line} ${p.statLabel} (${p.team || ''}${p.opp ? ' vs ' + p.opp : ''}): ${pct(pe.prob)} fair chance, ${pe.edge >= 0 ? '+' : ''}${(pe.edge * 100).toFixed(1)}% edge${whyLine(p) ? '. ' + whyLine(p) : ''}.`; const url = location.origin + location.pathname; if (navigator.share) navigator.share({ title: 'Bet Finder pick', text: txt, url }).catch(() => {}); else navigator.clipboard?.writeText(txt + ' ' + url).then(() => alertSoft('Pick copied')); } return; }
  const sh = e.target.closest('[data-share]'); if (sh) { const url = location.origin + location.pathname; if (navigator.share) navigator.share({ title: 'Bet Finder', text: 'Daily PrizePicks and sportsbook edges', url }).catch(() => {}); else navigator.clipboard?.writeText(url).then(() => alertSoft('Link copied')); return; }
  const a2 = e.target.closest('[data-a2hsdone]'); if (a2) { S.a2hsDone = 1; saveSettings(); render(); return; }
  const ins = e.target.closest('[data-install]'); if (ins && deferredInstall) { deferredInstall.prompt(); deferredInstall.userChoice.finally(() => { deferredInstall = null; S.a2hsDone = 1; saveSettings(); render(); }); return; }
  const tip = e.target.closest('[data-tipdone]'); if (tip) { S.tipDone = 1; saveSettings(); render(); return; }
  const bc = e.target.closest('[data-bcat]'); if (bc) { bestCat = bc.dataset.bcat; render(); return; }
  const os = e.target.closest('[data-osec]'); if (os) { oddsSec = os.dataset.osec; render(); return; }
  const ok = e.target.closest('[data-okind]'); if (ok) { oddsKind = ok.dataset.okind; render(); return; }
  const me = e.target.closest('[data-minev]'); if (me) { minEv = Number(me.dataset.minev); render(); return; }
  if (e.target.closest('.pexpand button, .pexpand a')) { /* buttons inside an open card handled below */ }
  else { const op = e.target.closest('[data-open]'); if (op) { const id = op.dataset.open; openProps.has(id) ? openProps.delete(id) : (openProps.add(id), justOpened = id); buzz(6); render(); return; } }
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
  const wasWin = bets.find((x) => x.id === b.id)?.result === 'win';
  bets = bets.filter((x) => x.id !== b.id).concat(b);
  saveBets();
  render();
  if (b.result === 'win' && !wasWin) { confetti(); buzz([20, 60, 20, 60, 40]); alertSoft('🎉 Winner! Cashed it'); }
});

$('#searchBtn').addEventListener('click', () => { S.tab = 'players'; saveSettings(); if (location.hash) location.hash = ''; render(); setTimeout(() => $('#playerSearch')?.focus(), 50); });
$('#settingsBtn').addEventListener('click', () => {
  $('#setBooks').innerHTML = Object.entries(BOOKS).map(([k, n]) => `<label class="row"><input type="checkbox" value="${k}" ${myBooks().includes(k) ? 'checked' : ''}> ${n}</label>`).join('');
  $('#setBreakeven').value = S.breakeven; $('#setBankroll').value = S.bankroll; $('#setBench').checked = !!S.bench; $('#setTheme').value = S.theme || 'dark';
  $('#sourceList').innerHTML = D ? D.sources.map((s) => `<div>${s.ok ? '✅' : '❌'} ${esc(s.name)}${s.ok ? '' : ` <span class="red">(${esc(s.status)})</span>`}</div>`).join('') + (D.oddsApiCreditsLeft != null ? `<div>The Odds API credits left (estimate): ${D.oddsApiCreditsLeft}</div>` : '') : 'No data loaded.';
  $('#settings').showModal();
});
$('#settings').addEventListener('close', () => {
  S.breakeven = Number($('#setBreakeven').value) || 54.2; S.bankroll = Number($('#setBankroll').value) || 0; S.bench = $('#setBench').checked; S.theme = $('#setTheme').value; S.books = $$('#setBooks input:checked').map((i) => i.value); saveSettings(); render();
});

// Refresh when you come back to the app.
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
takeFriendLink();
load();
