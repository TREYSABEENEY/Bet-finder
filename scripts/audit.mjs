// Grade check: re-grades every finished pick from ESPN's final box score (a different ESPN feed than the
// player game logs the first grade comes from) and fixes any grade that doesn't match.
// fetch.mjs runs it once a day on the saved picks. Run by hand (`node scripts/audit.mjs`) to only print a report.
import fs from 'node:fs';
import path from 'node:path';
import { getJSON, pool } from './lib.mjs';
import { LEAGUES, LOG_COLS } from './sources.mjs';

const summaries = new Map(); // "NBA|401..." -> parsed box score (or null)
async function boxScore(league, gameId) {
  const key = `${league}|${gameId}`;
  if (summaries.has(key)) return summaries.get(key);
  const L = LEAGUES[league];
  const j = L ? await getJSON(`https://site.api.espn.com/apis/site/v2/sports/${L.espn}/summary?event=${gameId}`) : null;
  let out = null;
  const comp = j?.header?.competitions?.[0];
  if (comp) {
    const st = comp.status?.type || {};
    const side = (h) => comp.competitors?.find((c) => c.homeAway === h);
    const players = {}; // athleteId -> { key: raw stat string } (all stat groups merged)
    const played = new Set();
    for (const team of j.boxscore?.players || []) {
      for (const grp of team.statistics || []) {
        const keys = grp.keys || grp.names || [];
        for (const a of grp.athletes || []) {
          const id = String(a.athlete?.id || ''); if (!id) continue;
          const row = (players[id] ||= {});
          if (!a.didNotPlay && (a.stats || []).length) played.add(id);
          keys.forEach((k, i) => { if (a.stats?.[i] != null && row[k] == null) row[k] = a.stats[i]; });
        }
      }
    }
    out = {
      final: !!st.completed || st.state === 'post',
      status: st.name || st.state || '',
      home: Number(side('home')?.score), away: Number(side('away')?.score),
      players, played, hasBox: (j.boxscore?.players || []).length >= 2 && Object.keys(players).length > 0,
    };
  }
  summaries.set(key, out);
  return out;
}

// Same column rules as the game logs (sources.mjs LOG_COLS), read from the box score row.
// NHL box scores have no "points" column: points = goals + assists.
const BOX_COLS = { NHL: { pts: [['goals'], ['assists']] } };
function statFromBox(row, code, league) {
  const parts = BOX_COLS[league]?.[code] || LOG_COLS[code];
  if (!row || !parts) return null;
  let sum = 0;
  for (const opts of parts) {
    let got = null;
    for (const n of opts) {
      if (row[n] == null) continue;
      let v = String(row[n]);
      if (n.includes('-') || n.includes('/')) v = v.split(/[-/]/)[n.startsWith('completions/') && opts[0] !== n ? 1 : 0];
      if (code === 'toi' || code === 'min') v = v.includes(':') ? String(Number(v.split(':')[0]) + Number(v.split(':')[1]) / 60) : v;
      const x = parseFloat(v);
      if (Number.isFinite(x)) { got = x; break; }
    }
    if (got == null) return null;
    sum += got;
  }
  return sum;
}

const propOutcome = (k, v) => (v === k.line ? 'push' : (v > k.line) === (k.side === 'Over') ? 'win' : 'loss');
function gameOutcome(k, hs, as) {
  let d;
  if (k.market === 'Total') d = (hs + as - k.pt) * (k.key === 'over' ? 1 : -1);
  else if (k.market === 'Spread') d = (k.key === 'home' ? hs - as : as - hs) + k.pt;
  else d = k.key === 'home' ? hs - as : as - hs;
  return d > 0 ? 'win' : d < 0 ? 'loss' : 'push';
}

// picks / gamePicks: the saved pick objects (changed in place when fix=true).
// Returns what was checked and every grade that was changed (or would be, when fix=false).
// pendingOnly: only grade picks that have no grade yet (every run). Otherwise re-check every pick in the last `days` (once a day).
export async function auditGrades({ picks = {}, gamePicks = {}, now = new Date(), days = 60, fix = false, pendingOnly = false, log = console.log }) {
  const HOUR = 3600e3;
  // Two hours after the start is the earliest any of these games can end; ESPN's "final" flag decides the rest.
  const want = (k) => now - new Date(k.start) < days * 24 * HOUR && now - new Date(k.start) > 2 * HOUR && (!pendingOnly || !k.result);
  const propIds = Object.keys(picks).filter((id) => want(picks[id]));
  const gameIds = Object.keys(gamePicks).filter((id) => want(gamePicks[id]));
  const need = [...new Set([...propIds.map((id) => `${picks[id].league}|${picks[id].gameId}`), ...gameIds.map((id) => `${gamePicks[id].league}|${gamePicks[id].gameId}`)])];
  await pool(need, 6, (key) => { const [lg, gid] = key.split('|'); return boxScore(lg, gid); });

  const rep = { at: now.toISOString(), days, props: { checked: 0, ok: 0, unverified: 0 }, games: { checked: 0, ok: 0, unverified: 0 }, changes: [], unverifiedWhy: {} };
  const why = (r) => { rep.unverifiedWhy[r] = (rep.unverifiedWhy[r] || 0) + 1; };
  const change = (kind, id, k, from, to, note) => {
    rep.changes.push({ kind, id, fromOutcome: from?.outcome || null, toOutcome: to?.outcome || null, league: k.league, start: k.start, what: kind === 'prop' ? `${k.player} ${k.side} ${k.line} ${k.statLabel || k.stat}` : `${k.game} ${k.market} ${k.side}`,
      from: from ? `${from.outcome}${from.value != null ? ` (${from.value})` : from.home != null ? ` (${from.away}-${from.home})` : ''}` : 'ungraded',
      to: to ? `${to.outcome}${to.value != null ? ` (${to.value})` : to.home != null ? ` (${to.away}-${to.home})` : ''}` : 'ungraded (game not final)', note });
  };

  for (const id of propIds) {
    const k = picks[id];
    const b = summaries.get(`${k.league}|${k.gameId}`);
    rep.props.checked++;
    if (!b) { rep.props.unverified++; why('box score not available'); continue; }
    if (!b.final) {
      // ESPN says the game isn't over (still going, delayed or postponed): a grade now is premature.
      if (k.result && k.result.outcome !== 'void') { change('prop', id, k, k.result, null, `game status ${b.status}`); if (fix) delete k.result; }
      else if (k.result?.outcome === 'void' && /postponed|canceled|cancelled|suspended/i.test(b.status)) rep.props.ok++;
      else { rep.props.unverified++; why('game not final'); }
      continue;
    }
    if (!b.hasBox) { rep.props.unverified++; why('no player box score'); continue; }
    let truth;
    if (!b.played.has(String(k.athleteId))) truth = { value: null, outcome: 'void' };
    else {
      const v = statFromBox(b.players[String(k.athleteId)], k.stat, k.league);
      if (v == null) { rep.props.unverified++; why(`${k.league} ${k.stat} not in box score`); continue; }
      truth = { value: v, outcome: propOutcome(k, v) };
    }
    const cur = k.result;
    if (cur && cur.outcome === truth.outcome && (cur.value ?? null) === (truth.value ?? null)) { rep.props.ok++; continue; }
    // A void from the game log while the box score shows stats, or a missing grade: both get the box score grade.
    change('prop', id, k, cur, truth, !cur ? 'was never graded' : cur.outcome === truth.outcome ? 'final stat differed' : 'wrong result');
    if (fix) k.result = { ...truth, checked: now.toISOString() };
  }

  for (const id of gameIds) {
    const k = gamePicks[id];
    const b = summaries.get(`${k.league}|${k.gameId}`);
    rep.games.checked++;
    if (!b) { rep.games.unverified++; why('box score not available'); continue; }
    if (!b.final) {
      if (k.result && k.result.outcome !== 'void') { change('game', id, k, k.result, null, `game status ${b.status}`); if (fix) delete k.result; }
      else if (k.result?.outcome === 'void') rep.games.ok++;
      else { rep.games.unverified++; why('game not final'); }
      continue;
    }
    if (!Number.isFinite(b.home) || !Number.isFinite(b.away) || (k.market !== 'Winner' && !Number.isFinite(k.pt))) { rep.games.unverified++; why('no final score'); continue; }
    const truth = { home: b.home, away: b.away, outcome: gameOutcome(k, b.home, b.away) };
    const cur = k.result;
    if (cur && cur.outcome === truth.outcome && cur.home === truth.home && cur.away === truth.away) { rep.games.ok++; continue; }
    change('game', id, k, cur, truth, !cur ? 'was never graded' : cur.outcome === truth.outcome ? 'final score differed' : 'wrong result');
    if (fix) k.result = { ...truth, checked: now.toISOString() };
  }
  if (pendingOnly && !rep.changes.length) return rep;
  log(`Grade check (${pendingOnly ? 'new finals' : `${days} days`}): props ${JSON.stringify(rep.props)} | game picks ${JSON.stringify(rep.games)} | changes ${rep.changes.length}${fix ? ' (fixed)' : ' (report only)'}`);
  if (Object.keys(rep.unverifiedWhy).length) log('Not checked:', JSON.stringify(rep.unverifiedWhy));
  for (const c of rep.changes.filter((c) => !pendingOnly || c.note !== 'was never graded').slice(0, 300)) log(`  ${c.kind} ${c.league} ${c.start.slice(0, 10)} ${c.what}: ${c.from} -> ${c.to} [${c.note}]`);
  return rep;
}

// Run by hand: report on the saved data without changing it.
if (import.meta.url === `file://${process.argv[1]}`) {
  const DATA = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data');
  const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch { return {}; } };
  const picks = read('picks.json'), gamePicks = read('game-picks.json');
  console.log(`Saved picks: ${Object.keys(picks).length} props, ${Object.keys(gamePicks).length} game picks`);
  // Sample one box score per league so missing stat columns are easy to spot.
  await auditGrades({ picks, gamePicks, days: Number(process.env.AUDIT_DAYS || 60), fix: false });
  const seen = new Set();
  for (const [key, b] of summaries) {
    const lg = key.split('|')[0]; if (!b?.hasBox || seen.has(lg)) continue; seen.add(lg);
    console.log(`${lg} box score columns:`, [...new Set(Object.values(b.players).flatMap((r) => Object.keys(r)))].join(','));
  }
}
