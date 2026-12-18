// The data job. GitHub runs this on a schedule, then publishes the website with fresh data.
// Output: site/data/latest.json (what the app reads). Cache + history live in data/ (kept between runs).
import fs from 'node:fs';
import path from 'node:path';
import { sourceLog, normName, overProbAtLine, STAT_LABEL } from './lib.mjs';
import {
  LEAGUES, espnGames, espnInjuries, prizePicks, draftKingsProps, draftKingsSplits,
  oddsApiGameLines, espnRosterIndex, espnGameLog,
} from './sources.mjs';
import { pool } from './lib.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA = path.join(ROOT, 'data');
const OUT = path.join(ROOT, 'site', 'data');
fs.mkdirSync(path.join(DATA, 'cache'), { recursive: true });
fs.mkdirSync(path.join(DATA, 'debug'), { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJSON = (f, v) => fs.writeFileSync(f, JSON.stringify(v));

const now = new Date();
const HOUR = 3600e3;
// "Game day" in US time: shift back 8 hours so late games count as the same day.
const gameDay = new Date(now.getTime() - 8 * HOUR);
const yesterday = new Date(gameDay.getTime() - 24 * HOUR);
const tomorrow = new Date(gameDay.getTime() + 24 * HOUR);
const state = readJSON(path.join(DATA, 'state.json'), { oddsApi: {}, creditsLeft: null });
const history = readJSON(path.join(DATA, 'history.json'), {});
const ODDS_KEY = process.env.ODDS_API_KEY || '';
const MAX_LOGS_PER_RUN = Number(process.env.MAX_LOGS_PER_RUN || 150);

const leagues = (process.env.LEAGUES || 'NBA,NFL,NHL').split(',');

const games = [], injuries = [], ppProps = [], dkProps = [], unknown = {};
const b2b = new Set(); // team abbreviations playing on back-to-back days

for (const lg of leagues) {
  const [today, tmw, yday, inj, pp, dk] = await Promise.all([
    espnGames(lg, gameDay),
    lg === 'NFL' ? espnGames(lg, tomorrow) : Promise.resolve([]),
    lg === 'NFL' ? Promise.resolve([]) : espnGames(lg, yesterday),
    espnInjuries(lg),
    prizePicks(lg),
    draftKingsProps(lg),
  ]);
  let lgGames = [...today, ...tmw];
  // NFL: also grab the rest of this week's slate (ESPN's default view).
  if (lg === 'NFL') {
    const week = await espnGames(lg, null).catch(() => []);
    for (const g of week) if (!lgGames.find((x) => x.id === g.id)) lgGames.push(g);
  }
  for (const g of yday) { b2b.add(`${lg}|${g.home.abbr}`); b2b.add(`${lg}|${g.away.abbr}`); }

  // Backup DraftKings game lines from The Odds API, only when ESPN is missing them,
  // at most every 12 hours per league, and never below 60 credits left.
  const missing = lgGames.filter((g) => g.state === 'pre' && !g.lines);
  const last = state.oddsApi[lg] ? new Date(state.oddsApi[lg]).getTime() : 0;
  if (ODDS_KEY && missing.length && now - last > 12 * HOUR && (state.creditsLeft == null || state.creditsLeft > 60)) {
    const lines = await oddsApiGameLines(lg, ODDS_KEY);
    state.oddsApi[lg] = now.toISOString();
    if (lines) {
      state.creditsLeft = (state.creditsLeft ?? 500) - 3;
      for (const g of missing) {
        const m = lines.find((l) => l.home === g.home.name && l.away === g.away.name);
        if (m) g.lines = { provider: 'DraftKings (The Odds API)', total: m.total, spread: m.spread, homeML: m.homeML, awayML: m.awayML };
      }
    }
  }

  games.push(...lgGames);
  injuries.push(...inj);
  ppProps.push(...pp.props);
  dkProps.push(...dk.props);
  unknown[lg] = { prizePicks: pp.unknownStats, draftKings: dk.unknownStats };
}

for (const g of games) {
  g.homeB2B = b2b.has(`${g.league}|${g.home.abbr}`);
  g.awayB2B = b2b.has(`${g.league}|${g.away.abbr}`);
}

// ---------------- Betting splits ----------------
const splits = await draftKingsSplits();
if (splits.raw) fs.writeFileSync(path.join(DATA, 'debug', 'dk-splits.html'), splits.raw);

// ---------------- History (for line movement) ----------------
const t = now.toISOString();
function track(k, line, extra) {
  const arr = (history[k] ||= []);
  const lastPt = arr[arr.length - 1];
  if (!lastPt || lastPt[1] !== line || lastPt[2] !== extra) arr.push([t, line, extra ?? null]);
}
for (const p of ppProps) if (p.type === 'standard') track(`PP|${p.league}|${p.key}|${p.stat}`, p.line);
for (const p of dkProps) track(`DK|${p.league}|${p.key}|${p.stat}`, p.line, Math.round(p.fairOver * 1000) / 1000);
for (const g of games) if (g.lines) track(`G|${g.id}`, g.lines.spread, g.lines.total);
for (const r of splits.rows) track(`S|${r.game}|${r.market}|${r.side}`, r.odds, r.betsPct);
// Drop anything older than 4 days.
for (const [k, arr] of Object.entries(history)) {
  const kept = arr.filter((x) => now - new Date(x[0]) < 4 * 24 * HOUR);
  if (kept.length) history[k] = kept; else delete history[k];
}
const firstToday = (k) => (history[k] || []).find((x) => now - new Date(x[0]) < 24 * HOUR) || null;

// ---------------- Hit rates from ESPN game logs ----------------
const logsCache = {};
for (const lg of leagues) {
  const rf = path.join(DATA, 'cache', `roster-${lg}.json`);
  let roster = readJSON(rf, null);
  if (!roster || now - new Date(roster.at) > 24 * HOUR) {
    const idx = await espnRosterIndex(lg);
    if (Object.keys(idx).length) { roster = { at: t, idx }; writeJSON(rf, roster); }
  }
  const lf = path.join(DATA, 'cache', `logs-${lg}.json`);
  const cache = readJSON(lf, {});
  const wanted = [...new Set(ppProps.filter((p) => p.league === lg).map((p) => p.key))]
    .map((k) => ({ k, a: roster?.idx?.[k] }))
    .filter((x) => x.a && (!cache[x.k] || now - new Date(cache[x.k].at) > 12 * HOUR))
    .slice(0, MAX_LOGS_PER_RUN);
  await pool(wanted, 6, async ({ k, a }) => {
    const log = await espnGameLog(lg, a.id);
    if (log) cache[k] = { at: t, team: a.team, games: log.games };
    if (log && !logsCache._names) logsCache._names = log.names;
  });
  writeJSON(lf, cache);
  logsCache[lg] = cache;
}
sourceLog.push({ name: 'ESPN game logs (hit rates)', ok: true, status: 'cached', at: t });

function hitRates(p) {
  const log = logsCache[p.league]?.[p.key];
  if (!log) return null;
  const vals = log.games.map((g) => ({ v: g[p.stat], opp: g.opp })).filter((x) => x.v != null);
  if (!vals.length) return null;
  const rate = (arr) => (arr.length ? arr.filter((x) => x.v > p.line).length / arr.length : null);
  const oppAbbr = (p.opp || '').replace(/^(vs|@)\s*/i, '').trim().toUpperCase();
  const vsOpp = vals.filter((x) => x.opp && x.opp.toUpperCase() === oppAbbr);
  const avg = (arr) => arr.reduce((s, x) => s + x.v, 0) / arr.length;
  return {
    l5: rate(vals.slice(0, 5)), l10: rate(vals.slice(0, 10)), l20: rate(vals.slice(0, 20)),
    vsOpp: rate(vsOpp), vsOppN: vsOpp.length,
    avg10: Math.round(avg(vals.slice(0, 10)) * 10) / 10,
    last10: vals.slice(0, 10).map((x) => x.v),
  };
}

// ---------------- Merge: PrizePicks line + DraftKings fair odds + context ----------------
const dkIndex = new Map(dkProps.map((p) => [`${p.league}|${p.key}|${p.stat}`, p]));
const outByTeam = {}; // "NBA|Los Angeles Lakers" -> [players out]
for (const i of injuries) if (/^out$|doubtful/i.test(i.status || '')) (outByTeam[`${i.league}|${i.team}`] ||= []).push(i.player);
const injByKey = new Map(injuries.map((i) => [`${i.league}|${i.key}`, i]));
const teamName = {}; // abbr -> full name
for (const g of games) { teamName[`${g.league}|${g.home.abbr}`] = g.home.name; teamName[`${g.league}|${g.away.abbr}`] = g.away.name; }
const gameFor = (lg, abbr) => games.find((g) => g.league === lg && (g.home.abbr === abbr || g.away.abbr === abbr) && g.state !== 'post');

const props = ppProps.map((p) => {
  const dk = dkIndex.get(`${p.league}|${p.key}|${p.stat}`);
  let fairOver = null;
  if (dk) fairOver = overProbAtLine(dk.fairOver, dk.line, p.line, p.stat);
  const inj = injByKey.get(`${p.league}|${p.key}`);
  const full = teamName[`${p.league}|${p.team}`];
  const g = gameFor(p.league, p.team);
  const ppFirst = firstToday(`PP|${p.league}|${p.key}|${p.stat}`);
  const dkFirst = firstToday(`DK|${p.league}|${p.key}|${p.stat}`);
  return {
    ...p,
    statLabel: STAT_LABEL[p.stat] || p.statRaw,
    dk: dk ? { line: dk.line, over: dk.over, under: dk.under, fairOver: dk.fairOver } : null,
    fairOver: fairOver != null ? Math.round(fairOver * 1000) / 1000 : null,
    lineSameAsDK: dk ? dk.line === p.line : null,
    injury: inj ? { status: inj.status, note: inj.note } : null,
    teammatesOut: full ? (outByTeam[`${p.league}|${full}`] || []).filter((n) => normName(n) !== p.key).slice(0, 6) : [],
    hits: hitRates(p),
    move: {
      ppOpen: ppFirst ? ppFirst[1] : null,
      dkOpen: dkFirst ? dkFirst[1] : null,
      dkFairOpen: dkFirst ? dkFirst[2] : null,
    },
    gameId: g?.id || null,
  };
});

// Game line movement + splits joined onto games.
for (const g of games) {
  const f = firstToday(`G|${g.id}`);
  g.open = f ? { spread: f[1], total: f[2] } : null;
  const nick = (n = '') => n.split(' ').slice(-1)[0];
  g.splits = splits.rows.filter((r) => r.game.includes(nick(g.home.name)) && r.game.includes(nick(g.away.name)))
    .map((r) => ({ ...r, open: firstToday(`S|${r.game}|${r.market}|${r.side}`)?.[1] ?? null }));
}

const latest = {
  updated: t,
  leagues,
  sources: sourceLog.reduce((acc, s) => {
    // collapse many calls into one line per source family
    const fam = s.name.replace(/ \d{8}$/, '').replace(/^(DraftKings (NBA|NFL|NHL)) (?!menu).*/, '$1 props');
    const cur = acc.find((x) => x.name === fam);
    if (!cur) acc.push({ name: fam, ok: s.ok, status: s.status, count: 1, fails: s.ok ? 0 : 1 });
    else { cur.count++; if (!s.ok) cur.fails++; cur.ok = cur.ok || s.ok; }
    return acc;
  }, []),
  oddsApiCreditsLeft: state.creditsLeft,
  games,
  injuries,
  props,
  splits: splits.rows,
  unknownStats: unknown,
};

writeJSON(path.join(OUT, 'latest.json'), latest);
writeJSON(path.join(DATA, 'history.json'), history);
writeJSON(path.join(DATA, 'state.json'), state);
writeJSON(path.join(DATA, 'debug', 'sources.json'), { sourceLog, unknown, logNames: logsCache._names || null });

const matched = props.filter((p) => p.dk).length;
console.log(`Games ${games.length} | PrizePicks props ${ppProps.length} | DraftKings props ${dkProps.length} | matched ${matched} | injuries ${injuries.length} | splits rows ${splits.rows.length}`);
for (const s of latest.sources) console.log(`${s.ok ? 'OK ' : 'FAIL'} ${s.name} (${s.count} calls, ${s.fails} failed) ${s.ok ? '' : s.status}`);
