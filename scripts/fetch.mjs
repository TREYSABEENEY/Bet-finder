// The data job. GitHub runs this on a schedule, then publishes the website with fresh data.
// Output: site/data/latest.json (what the app reads). Cache + history live in data/ (kept between runs).
import fs from 'node:fs';
import path from 'node:path';
import { sourceLog, normName, overProbAtLine, STAT_LABEL, pool } from './lib.mjs';
import {
  espnGames, espnLiveLines, espnInjuries, espnDraftKingsProps, espnAthleteName, oddsApiPrizePicks,
  draftKingsSplits, oddsApiGameLines, espnRosterIndex, espnGameLog,
} from './sources.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA = path.join(ROOT, 'data');
const OUT = path.join(ROOT, 'site', 'data');
for (const d of [path.join(DATA, 'cache'), path.join(DATA, 'debug'), OUT]) fs.mkdirSync(d, { recursive: true });

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJSON = (f, v) => fs.writeFileSync(f, JSON.stringify(v));

const now = new Date();
const t = now.toISOString();
const oddsAgeMin = (u) => { const ms = Date.parse(u || ''); return Number.isFinite(ms) ? Math.max(0, (now - ms) / 60000) : 0; };
const HOUR = 3600e3;
// "Game day" in US time: shift back 8 hours so late games count as the same day.
const gameDay = new Date(now.getTime() - 8 * HOUR);
const dayKey = gameDay.toISOString().slice(0, 10);
const yesterday = new Date(gameDay.getTime() - 24 * HOUR);
const tomorrow = new Date(gameDay.getTime() + 24 * HOUR);
const state = readJSON(path.join(DATA, 'state.json'), {});
state.oddsApi ||= {}; state.ppPulled ||= {};
const history = readJSON(path.join(DATA, 'history.json'), {});
const ppStore = readJSON(path.join(DATA, 'cache', 'prizepicks.json'), {}); // { NBA: { day, lines } }
const names = readJSON(path.join(DATA, 'cache', 'athletes.json'), {}); // "NBA|id" -> { name, key, team }
const ODDS_KEY = process.env.ODDS_API_KEY || '';
const MAX_LOGS_PER_RUN = Number(process.env.MAX_LOGS_PER_RUN || 150);
// The Odds API free plan = 500 credits a month. Daily budget for PrizePicks lines:
const PP_DAILY_CREDITS = Number(process.env.PP_DAILY_CREDITS || 14);
const leagues = (process.env.LEAGUES || 'NBA,NFL,NHL').split(',');

const games = [], injuries = [], dkProps = [], ppLines = [], unknown = {};
const b2b = new Set();

for (const lg of leagues) {
  // Rosters: name <-> ESPN id, refreshed once a day.
  const rf = path.join(DATA, 'cache', `roster-${lg}.json`);
  let roster = readJSON(rf, null);
  // Refresh daily, or now if the saved roster is from before names were stored.
  if (!roster || now - new Date(roster.at) > 24 * HOUR || !Object.values(roster.idx || {})[0]?.name) {
    const idx = await espnRosterIndex(lg);
    if (Object.keys(idx).length) { roster = { at: t, idx }; writeJSON(rf, roster); }
  }
  for (const [k, a] of Object.entries(roster?.idx || {})) names[`${lg}|${a.id}`] = { name: a.name || names[`${lg}|${a.id}`]?.name || properCase(k), key: k, team: a.team };

  const [today, tmw, yday, inj, wk] = await Promise.all([
    espnGames(lg, gameDay),
    espnGames(lg, tomorrow),
    lg === 'NFL' ? Promise.resolve([]) : espnGames(lg, yesterday),
    espnInjuries(lg),
    lg === 'NFL' ? espnGames(lg, null) : Promise.resolve([]),
  ]);
  const lgGames = [];
  for (const g of [...today, ...wk, ...tmw]) if (!lgGames.find((x) => x.id === g.id)) lgGames.push(g);
  for (const g of yday) { b2b.add(`${lg}|${g.home.abbr}`); b2b.add(`${lg}|${g.away.abbr}`); }

  // Current DraftKings game lines for games not finished (the scoreboard copy can be hours old).
  await pool(lgGames.filter((g) => g.state !== 'post' && new Date(g.start) - now < 8 * 24 * HOUR), 6, async (g) => {
    const cur = await espnLiveLines(lg, g.id);
    if (cur && (cur.homeML != null || cur.spread != null)) g.lines = cur;
  });

  // DraftKings props (via ESPN) for games not finished, starting within ~36 hours.
  const propGames = lgGames.filter((g) => g.state !== 'post' && new Date(g.start) - now < (lg === 'NFL' ? 8 * 24 : 36) * HOUR).map((g) => g.id);
  const dk = await espnDraftKingsProps(lg, propGames);
  dkProps.push(...dk.props);

  // PrizePicks lines via The Odds API: once per game day per league (after 7am PT), within the daily credit budget.
  if (ODDS_KEY && ppStore[lg]?.day !== dayKey && now.getUTCHours() >= 15) {
    const pp = await oddsApiPrizePicks(lg, ODDS_KEY, PP_DAILY_CREDITS);
    ppStore[lg] = { day: dayKey, at: t, lines: pp.lines };
    state.ppPulled[lg] = dayKey;
    if (pp.remaining != null && Number.isFinite(pp.remaining)) state.creditsLeft = pp.remaining;
  }
  if (ppStore[lg]?.day === dayKey) ppLines.push(...ppStore[lg].lines);

  // Backup game lines from The Odds API, only when ESPN is missing them (max every 12 hours).
  const missing = lgGames.filter((g) => g.state === 'pre' && !g.lines);
  const last = state.oddsApi[lg] ? new Date(state.oddsApi[lg]).getTime() : 0;
  if (ODDS_KEY && missing.length && now - last > 12 * HOUR && (state.creditsLeft == null || state.creditsLeft > 100)) {
    const lines = await oddsApiGameLines(lg, ODDS_KEY);
    state.oddsApi[lg] = t;
    if (lines) {
      state.creditsLeft = (state.creditsLeft ?? 500) - 3;
      for (const g of missing) {
        const m = lines.find((l) => normName(l.home) === normName(g.home.name) && normName(l.away) === normName(g.away.name));
        if (m) g.lines = { provider: 'DraftKings (The Odds API)', total: m.total, spread: m.spread, homeML: m.homeML, awayML: m.awayML };
      }
    }
  }
  games.push(...lgGames);
  injuries.push(...inj);
  unknown[lg] = dk.unknownStats;
}
for (const g of games) {
  g.homeB2B = b2b.has(`${g.league}|${g.home.abbr}`);
  g.awayB2B = b2b.has(`${g.league}|${g.away.abbr}`);
}

// Names for any prop athletes not on a roster we already have.
const missingIds = [...new Set(dkProps.filter((p) => !names[`${p.league}|${p.athleteId}`]).map((p) => `${p.league}|${p.athleteId}`))].slice(0, 200);
await pool(missingIds, 6, async (k) => {
  const [lg, id] = k.split('|');
  const a = await espnAthleteName(lg, id);
  if (a) names[k] = { name: a.name, key: normName(a.name), team: null };
});

// ---------------- Betting splits ----------------
const splits = await draftKingsSplits();
if (splits.raw) fs.writeFileSync(path.join(DATA, 'debug', 'dk-splits.html'), splits.raw);
if (!splits.rows.length && splits.sample) console.log('Splits page text sample:\n' + splits.sample.join(' | '));

// ---------------- History (for line movement) ----------------
function track(k, a, b) {
  const arr = (history[k] ||= []);
  const lastPt = arr[arr.length - 1];
  if (!lastPt || lastPt[1] !== a || lastPt[2] !== (b ?? null)) arr.push([t, a, b ?? null]);
}
for (const p of dkProps) track(`DK|${p.league}|${p.athleteId}|${p.stat}`, p.line, round(p.fairOver));
for (const g of games) if (g.lines) track(`G|${g.id}`, g.lines.spread, g.lines.total);
for (const r of splits.rows) track(`S|${r.game}|${r.market}|${r.side}`, r.odds, r.betsPct);
for (const [k, arr] of Object.entries(history)) {
  const kept = arr.filter((x) => now - new Date(x[0]) < 4 * 24 * HOUR);
  if (kept.length) history[k] = kept; else delete history[k];
}
const firstToday = (k) => (history[k] || []).find((x) => now - new Date(x[0]) < 24 * HOUR) || null;

// ---------------- Hit rates from ESPN game logs ----------------
const logs = {};
for (const lg of leagues) {
  const lf = path.join(DATA, 'cache', `logs-${lg}.json`);
  const cache = readJSON(lf, {});
  const ids = [...new Set(dkProps.filter((p) => p.league === lg).map((p) => p.athleteId))];
  const todo = ids.filter((id) => !cache[id] || now - new Date(cache[id].at) > 12 * HOUR).slice(0, MAX_LOGS_PER_RUN);
  let logNames = null;
  await pool(todo, 6, async (id) => {
    const log = await espnGameLog(lg, id);
    if (log) { cache[id] = { at: t, games: log.games }; logNames ||= log.names; }
  });
  if (logNames) console.log(`ESPN ${lg} game log columns:`, logNames.join(','));
  writeJSON(lf, cache);
  logs[lg] = cache;
}

function hitRates(league, athleteId, stat, line, oppAbbr) {
  const log = logs[league]?.[athleteId];
  if (!log) return null;
  const vals = log.games.map((g) => ({ v: g[stat], opp: g.opp })).filter((x) => x.v != null);
  if (!vals.length) return null;
  const rate = (arr) => (arr.length ? arr.filter((x) => x.v > line).length / arr.length : null);
  const vsOpp = vals.filter((x) => x.opp && oppAbbr && x.opp.toUpperCase() === oppAbbr.toUpperCase());
  const avg = (arr) => arr.reduce((s, x) => s + x.v, 0) / arr.length;
  return {
    l5: rate(vals.slice(0, 5)), l10: rate(vals.slice(0, 10)), l20: rate(vals.slice(0, 20)),
    vsOpp: rate(vsOpp), vsOppN: vsOpp.length,
    avg10: Math.round(avg(vals.slice(0, 10)) * 10) / 10,
    last10: vals.slice(0, 10).map((x) => x.v),
  };
}

// ---------------- Build the prop list ----------------
const outByTeam = {};
for (const i of injuries) if (/^out$|doubtful/i.test(i.status || '')) (outByTeam[`${i.league}|${i.team}`] ||= []).push(i.player);
const injByKey = new Map(injuries.map((i) => [`${i.league}|${i.key}`, i]));
const ppIndex = new Map(ppLines.map((l) => [`${l.league}|${l.key}|${l.stat}`, l]));
const gameById = new Map(games.map((g) => [g.id, g]));

const props = dkProps.map((p) => {
  const who = names[`${p.league}|${p.athleteId}`] || {};
  const key = who.key || normName(who.name || '');
  const g = gameById.get(p.gameId);
  let side = null;
  if (g && who.team) side = g.home.abbr === who.team ? 'home' : g.away.abbr === who.team ? 'away' : null;
  const team = side ? g[side] : null;
  const opp = side ? g[side === 'home' ? 'away' : 'home'] : null;
  const pp = ppIndex.get(`${p.league}|${key}|${p.stat}`);
  const ppLine = pp ? pp.line : null;
  const line = ppLine ?? p.line;
  const inj = injByKey.get(`${p.league}|${key}`);
  const first = firstToday(`DK|${p.league}|${p.athleteId}|${p.stat}`);
  return {
    league: p.league,
    athleteId: p.athleteId,
    player: who.name && who.name !== who.name.toLowerCase() ? who.name : properCase(who.name || '') || `Player ${p.athleteId}`,
    key,
    team: team?.abbr || who.team || null,
    opp: opp?.abbr || null,
    gameId: p.gameId,
    live: g?.state === 'in',
    stat: p.stat,
    statLabel: STAT_LABEL[p.stat] || p.stat,
    dk: { line: p.line, over: p.over, under: p.under, fairOver: round(p.fairOver), openLine: p.openLine, openFairOver: round(p.openFairOver), updated: p.updated },
    // Live prices move every few minutes, so a live price ESPN hasn't touched in 30+ minutes is likely old.
    // (Pregame prices often sit unchanged for hours and still match DraftKings, so age alone isn't used there.)
    stale: g?.state === 'in' && oddsAgeMin(p.updated) > 30,
    pp: ppLine != null ? { line: ppLine } : null,
    line,
    fairOver: round(overProbAtLine(p.fairOver, p.line, line, p.stat)),
    injury: inj ? { status: inj.status, note: inj.note } : null,
    teammatesOut: team ? (outByTeam[`${p.league}|${team.name}`] || []).filter((n) => normName(n) !== key).slice(0, 6) : [],
    hits: hitRates(p.league, p.athleteId, p.stat, line, opp?.abbr),
    seenFirst: first ? { line: first[1], fairOver: first[2] } : null,
  };
});
// Who matters: starters / regulars get "key", deep bench gets "bench".
const avgOf = (lg, id, col) => {
  const g = (logs[lg]?.[id]?.games || []).slice(0, 10).map((x) => x[col]).filter((v) => v != null);
  return g.length ? g.reduce((s, v) => s + v, 0) / g.length : null;
};
const byPlayer = new Map();
for (const p of props) (byPlayer.get(`${p.league}|${p.athleteId}`) || byPlayer.set(`${p.league}|${p.athleteId}`, []).get(`${p.league}|${p.athleteId}`)).push(p);
for (const [k, list] of byPlayer) {
  const { league, athleteId } = list[0];
  const lineOf = (stat) => list.find((p) => p.stat === stat)?.dk.line ?? 0;
  let score = 0, key = false;
  if (league === 'NBA') {
    const m = avgOf(league, athleteId, 'min');
    score = m ?? lineOf('pts');
    key = m != null ? m >= 20 : lineOf('pts') >= 10 || list.length >= 5;
  } else if (league === 'NHL') {
    const toi = avgOf(league, athleteId, 'toi');
    const goalie = list.some((p) => p.stat === 'saves');
    score = goalie ? 99 : toi ?? lineOf('sog') * 6;
    key = goalie || (toi != null ? toi >= 14 : lineOf('sog') >= 2.5 || list.length >= 4);
  } else {
    const yds = Math.max(lineOf('pass_yds'), lineOf('rush_yds'), lineOf('rec_yds'));
    score = yds;
    key = list.some((p) => p.stat === 'pass_yds') || yds >= 30;
  }
  for (const p of list) { p.role = key ? 'key' : 'bench'; p.importance = Math.round(score * 10) / 10; }
}

// "lebron james jr" -> "Lebron James Jr." (only used when ESPN gave no proper name)
function properCase(s = '') {
  return s.split(' ').map((w) => (/^(jr|sr)$/.test(w) ? w[0].toUpperCase() + w.slice(1) + '.' : /^(ii|iii|iv)$/.test(w) ? w.toUpperCase() : w.replace(/(^|[-'])([a-z])/g, (m, p, c) => p + c.toUpperCase()))).join(' ');
}

function round(x) { return x == null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000; }

for (const g of games) {
  const f = firstToday(`G|${g.id}`);
  g.open = f ? { spread: f[1], total: f[2] } : null;
  const nick = (n = '') => n.split(' ').slice(-1)[0];
  g.splits = splits.rows.filter((r) => r.league === g.league && r.game.includes(nick(g.home.name)) && r.game.includes(nick(g.away.name)))
    .map((r) => ({ ...r, open: firstToday(`S|${r.game}|${r.market}|${r.side}`)?.[1] ?? null }));
}

const families = [];
for (const s of sourceLog) {
  const fam = s.name.replace(/ \d{8}$/, '');
  const cur = families.find((x) => x.name === fam);
  if (!cur) families.push({ name: fam, ok: s.ok, status: s.status, count: 1, fails: s.ok ? 0 : 1 });
  else { cur.count++; if (!s.ok) { cur.fails++; cur.status = s.status; } cur.ok = cur.ok || s.ok; }
}
families.push({ name: 'PrizePicks lines (The Odds API, once a day)', ok: ppLines.length > 0, status: ppLines.length ? `${ppLines.length} lines` : 'none pulled yet today', count: 1, fails: 0 });
families.push({ name: 'Betting splits rows read', ok: splits.rows.length > 0, status: String(splits.rows.length), count: 1, fails: 0 });

const latest = {
  updated: t,
  leagues,
  sources: families,
  oddsApiCreditsLeft: state.creditsLeft ?? null,
  games,
  injuries,
  props,
  splits: splits.rows,
  unknownStats: unknown,
};
writeJSON(path.join(OUT, 'latest.json'), latest);
writeJSON(path.join(DATA, 'history.json'), history);
writeJSON(path.join(DATA, 'state.json'), state);
writeJSON(path.join(DATA, 'cache', 'prizepicks.json'), ppStore);
writeJSON(path.join(DATA, 'cache', 'athletes.json'), names);

console.log(`Games ${games.length} | DraftKings props ${dkProps.length} | PrizePicks lines ${ppLines.length} | matched ${props.filter((p) => p.pp).length} | with hit rates ${props.filter((p) => p.hits).length} | injuries ${injuries.length} | splits rows ${splits.rows.length} | credits left ${state.creditsLeft ?? '?'}`);
for (const lg of leagues) {
  const ages = props.filter((p) => p.league === lg).map((p) => oddsAgeMin(p.dk.updated)).sort((a, b) => a - b);
  if (ages.length) console.log(`Odds age ${lg}: ${ages.length} props, median ${Math.round(ages[ages.length >> 1])} min, stale ${props.filter((p) => p.league === lg && p.stale).length}`);
}
console.log('Unknown stat names:', JSON.stringify(unknown));
console.log('Sample players:', props.slice(0, 5).map((p) => `${p.player} (${p.team}, ${p.role})`).join(', '));
for (const s of families) console.log(`${s.ok ? 'OK  ' : 'FAIL'} ${s.name} (${s.count} calls, ${s.fails} failed) ${s.fails ? s.status : ''}`);
