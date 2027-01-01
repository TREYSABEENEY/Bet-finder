// The data job. GitHub runs this on a schedule, then publishes the website with fresh data.
// Output: site/data/latest.json (what the app reads). Cache + history live in data/ (kept between runs).
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { sourceLog, normName, overProbAtLine, STAT_LABEL, pool, devig, sameGame, impliedMean } from './lib.mjs';
import { gameMarkets, propMarkets, scan } from './ev.mjs';
import { addWeather, updateRefHistory, addRefs } from './factors.mjs';
import { buildAlerts, sendAlerts } from './alerts.mjs';
import { signalsOf, fit as fitLearning, learnFor } from './learn.mjs';
import {
  espnGames, espnLiveLines, espnInjuries, espnDraftKingsProps, espnDraftKingsSoccerProps, espnAthleteName, oddsApiPrizePicks, PP_MARKETS, oddsApiBoard, dkTypeMap, isSoccer, espnLineups, espnLastMatch, nbaOfficialInjuries, nflOfficialInjuries, nhlStartingGoalies,
  draftKingsSplits, oddsApiGameLines, espnRosterIndex, espnGameLog, oddsApiEvents, oddsApiEventProps, BACKFILL_MARKETS, NFL_GAMEDAY_MARKETS, espnTeamSchedule, isCollege,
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
// Every pick the app has shown (edge over the default 54.2% break-even), with its closing price and result.
const picks = readJSON(path.join(DATA, 'picks.json'), {});
// Long-term record of graded picks with their signals: what the app learns from (kept 2 years).
// Also published with the site, so it can be restored if the runner's cache is ever lost.
const ARCHIVE_F = path.join(DATA, 'learn-archive.json');
let learnArchive = readJSON(ARCHIVE_F, null);
if (!learnArchive) {
  try {
    const r = await fetch('https://treysabeeney.github.io/Bet-finder/data/learn-archive.json', { signal: AbortSignal.timeout(15000) });
    learnArchive = r.ok ? await r.json() : {};
    console.log('Learning archive restored from the live site:', Object.keys(learnArchive).length, 'picks');
  } catch { learnArchive = {}; }
}
const MODEL_F = path.join(DATA, 'cache', 'learn-model.json');
let learnModel = readJSON(MODEL_F, null);
const gameOver = (k) => now - new Date(k.start) > (k.league === 'NFL' ? 4.5 : 3.5) * HOUR;
const ppStore = readJSON(path.join(DATA, 'cache', 'prizepicks.json'), {}); // { NBA: { day, lines } }
const names = readJSON(path.join(DATA, 'cache', 'athletes.json'), {}); // "NBA|id" -> { name, key, team }
const ODDS_KEY = process.env.ODDS_API_KEY || '';
// Credits are only learned from paid calls, so once spending stops at the floor the app would never see the
// monthly refill. The sports list costs no credits and still reports the balance: check it hourly near the floor
// and right after a new month starts.
if (ODDS_KEY) {
  const month = now.toISOString().slice(0, 7);
  const due = state.creditsMonth !== month || ((state.creditsLeft ?? 0) <= 80 && now - new Date(state.creditsCheckedAt || 0) > HOUR);
  if (due) {
    try {
      const r = await fetch(`https://api.the-odds-api.com/v4/sports?apiKey=${encodeURIComponent(ODDS_KEY)}`, { signal: AbortSignal.timeout(15000) });
      const rem = Number(r.headers.get('x-requests-remaining'));
      if (r.ok && r.headers.get('x-requests-remaining') != null && Number.isFinite(rem)) {
        console.log(`Odds API credits check (free): ${state.creditsLeft ?? '?'} -> ${rem}`);
        state.creditsLeft = rem; state.creditsMonth = month; state.creditsCheckedAt = now.toISOString();
      }
    } catch { /* keep the last known balance */ }
  }
}
const MAX_LOGS_PER_RUN = Number(process.env.MAX_LOGS_PER_RUN || 150);
// The Odds API free plan = 500 credits a month. Daily budget for PrizePicks lines:
const PP_DAILY_CREDITS = Number(process.env.PP_DAILY_CREDITS || 14);
const leagues = (process.env.LEAGUES || 'NBA,NFL,NHL,EPL,LALIGA,UCL,NCAAB,NCAAF').split(',');
const boardStore = readJSON(path.join(DATA, 'cache', 'board.json'), {}); // { NBA: { at, day, events } }
const BACKFILL_F = path.join(DATA, 'cache', 'price-backfill.json');
const backfill = readJSON(BACKFILL_F, {}); // { NFL: { gameId: { at, pulls, books } } }
// How often we can afford the odds screen: 3 credits per sport per pull, keep 40 in reserve,
// and leave ~10 a day for the PrizePicks pull. With the free plan this works out to once a day;
// on a paid plan it speeds up on its own (down to every 15 minutes).
function boardPlan() {
  const left = state.creditsLeft ?? 0;
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const days = Math.max(1, (end - now) / (24 * HOUR));
  const perPull = 3 * 2; // about two sports a day have games
  const perDay = Math.floor((left - 40 - 10 * days) / days / perPull);
  const interval = perDay >= 2 ? Math.max(15 * 60e3, (14 * HOUR) / perDay) : 24 * HOUR;
  return { perDay, interval };
}
const inGameHours = () => { const h = now.getUTCHours(); return h >= 15 || h < 5; };

const extrasAll = []; // every other DraftKings market (team totals, periods, scorers), see gameExtras in sources.mjs
const games = [], injuries = [], dkProps = [], ppLines = [], bookLines = [], udLines = [], unknown = {};
const b2b = new Set();

const restCache = readJSON(path.join(DATA, 'cache', 'rest.json'), {}); // "EPL|teamId|day" -> last match
for (const lg of leagues) {
  if (isSoccer(lg)) { await soccerLeague(lg); continue; }
  if (isCollege(lg)) { await collegeLeague(lg); continue; }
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
  extrasAll.push(...(dk.extras || []));

  // ESPN has lines but no prices for a game starting within 30 hours: get DraftKings' prices from The Odds API.
  // At most twice per game (when first seen, and again in the last 4 hours if ESPN still has none),
  // and only while the month's credits stay on budget.
  {
    const bf = (backfill[lg] ||= {});
    for (const id of Object.keys(bf)) if (!lgGames.some((g) => g.id === id && g.state === 'pre')) delete bf[id];
    const unpriced = lgGames.filter((g) => g.state === 'pre' && new Date(g.start) - now < 30 * HOUR && new Date(g.start) > now)
      .filter((g) => { const ps = dk.props.filter((p) => p.gameId === g.id); return ps.length >= 10 && !ps.some((p) => p.over != null); });
    const endM0 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    // NFL: every unpriced game gets DraftKings' prices for the main props once, about 4 hours before kickoff
    // (only a hard floor of 40 credits applies). Other leagues: the general backfill under the monthly budget.
    const gameday = lg === 'NFL';
    const mkts = gameday ? NFL_GAMEDAY_MARKETS : BACKFILL_MARKETS[lg] || [];
    const cost = mkts.length;
    const budgetOk = () => (state.creditsLeft ?? 0) - cost >= 40 + (gameday ? 0 : Math.max(1, (endM0 - now) / (24 * HOUR)) * 12);
    const due = unpriced.filter((g) => { const b = bf[g.id];
      if (gameday) return !b && new Date(g.start) - now < 4 * HOUR && new Date(g.start) - now > 10 * 60e3;
      return !b || (b.pulls < 2 && new Date(g.start) - now < 4 * HOUR && now - new Date(b.at) > HOUR); });
    if (ODDS_KEY && cost && due.length && budgetOk()) {
      const evs = await oddsApiEvents(lg, ODDS_KEY);
      for (const g of due) {
        if (!budgetOk()) { console.log(`Price backfill ${lg}: skipped ${g.away.abbr} @ ${g.home.abbr}, credits low`); break; }
        const ev = evs.find((e) => sameGame(g, e.home_team, e.away_team, e.commence_time));
        if (!ev) continue;
        const res = await oddsApiEventProps(lg, ODDS_KEY, ev.id, mkts);
        if (!res) continue;
        if (res.remaining != null) state.creditsLeft = res.remaining;
        bf[g.id] = { at: t, pulls: (bf[g.id]?.pulls || 0) + 1, books: res.books, stats: [...new Set(res.books.map((b) => b.stat))] };
        console.log(`Price backfill ${lg} ${g.away.abbr} @ ${g.home.abbr}: ${res.books.filter((b) => b.book === 'draftkings').length} DraftKings prices, ${res.books.length} book prices, credits left ${state.creditsLeft}`);
      }
    }
    for (const g of lgGames) if (bf[g.id]?.stats) g.pricedStats = bf[g.id].stats;
    for (const [id, b] of Object.entries(bf)) if (now - new Date(b.at) <= 30 * HOUR) bookLines.push(...b.books.map((x) => ({ ...x, gameId: id })));
  }

  // PrizePicks lines via The Odds API: once per game day per league (after 7am PT), within the daily credit budget.
  // (NBA/NHL: after 18 UTC = 10 AM PT / 1 PM ET. NFL: after 9 UTC = 1 AM PT / 4 AM ET on game day, so Sunday picks are up early;
  // PrizePicks and the books post NFL lines the day before. "books" = other sportsbooks priced in the same call.)
  // Second "pre-game" pull about an hour before the first game, only if credits are spare after the month's needs.
  const firstStart = Math.min(...lgGames.filter((g) => g.state === 'pre').map((g) => new Date(g.start).getTime()));
  const endM = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const spareCredits = (state.creditsLeft ?? 0) - 40 - Math.max(1, (endM - now) / (24 * HOUR)) * 16;
  // NFL game days: the early pull covers the whole slate in one go (2 markets per game), not the daily NBA-sized cap.
  const nflSoon = lgGames.filter((g) => g.state === 'pre' && new Date(g.start) - now < 30 * HOUR && new Date(g.start) > now).length;
  const ppNflSlateCost = nflSoon * (PP_MARKETS.NFL?.length || 0);
  // Top-up: an earlier capped pull today missed some games. Pull only those (same day, before they start).
  const nflTopup = lg === 'NFL' && ppStore[lg]?.day === dayKey && !ppStore[lg]?.topped && nflSoon > 0
    && (ppStore[lg].spent || 0) < ppNflSlateCost && (state.creditsLeft ?? 0) - 50 >= ppNflSlateCost - (ppStore[lg].spent || 0);
  if (ODDS_KEY && nflTopup) {
    const prevSpent = ppStore[lg].spent || 0;
    // Pulls before this change didn't record which games they covered; they took the earliest games in order.
    const evs0 = ppStore[lg].events || (await (async () => {
      const all = await oddsApiEvents(lg, ODDS_KEY) || [];
      return all.filter((e) => new Date(e.commence_time) - now < 30 * HOUR && new Date(e.commence_time) > now).slice(0, Math.floor(prevSpent / PP_MARKETS.NFL.length)).map((e) => e.id);
    })());
    const pp = await oddsApiPrizePicks(lg, ODDS_KEY, ppNflSlateCost - prevSpent, evs0);
    ppStore[lg] = { ...ppStore[lg], lines: [...ppStore[lg].lines, ...pp.lines], books: [...(ppStore[lg].books || []), ...pp.books], ud: [...(ppStore[lg].ud || []), ...pp.udLines],
      spent: prevSpent + pp.spent, events: [...evs0, ...pp.events], topped: true };
    if (pp.remaining != null && Number.isFinite(pp.remaining)) state.creditsLeft = pp.remaining;
    console.log(`PrizePicks pull NFL: added ${pp.events.length} games the morning pull missed (${pp.spent} credits)`);
  }
  const pregameDue = ppStore[lg]?.day === dayKey && ppStore[lg]?.pregame !== dayKey && Number.isFinite(firstStart)
    && firstStart - now < 75 * 60e3 && firstStart - now > 15 * 60e3 && PP_MARKETS[lg]?.length
    && (lg === 'NFL' ? now >= new Date('2027-01-01T00:00:00Z') && (state.creditsLeft ?? 0) - 50 >= ppNflSlateCost : spareCredits >= PP_DAILY_CREDITS);
  // Thin morning pull (PrizePicks posts most lines later in the day): one retry 3+ hours later if the budget allows.
  const ppCost = ppStore[lg]?.spent ?? Math.min(PP_DAILY_CREDITS, lgGames.filter((g) => g.state === 'pre' && new Date(g.start) - now < 30 * HOUR).length * (PP_MARKETS[lg]?.length || 0));
  const thin = lg !== 'NFL' && ppStore[lg]?.day === dayKey && !ppStore[lg]?.retried && ppCost > 0 && (ppStore[lg]?.lines?.length || 0) < 6 * ppCost
    && now - new Date(ppStore[lg].at) > 3 * HOUR && Number.isFinite(firstStart) && firstStart - now > 30 * 60e3
    && ((state.creditsLeft ?? 0) - 50) / Math.max(1, (endM - now) / (24 * HOUR)) >= ppCost;
  if (ODDS_KEY && (pregameDue || thin || ((ppStore[lg]?.day !== dayKey || (PP_MARKETS[lg]?.length && !ppStore[lg]?.books)) && now.getUTCHours() >= (lg === 'NFL' ? 9 : 18)))) {
    if (thin) console.log(`PrizePicks pull ${lg}: retrying, morning pull had only ${ppStore[lg].lines.length} lines`);
    // Spend no more than the month's credits allow: keep 50 at month end. (NFL pulls mostly land on Sundays,
    // so a per-league daily allowance averages out over the week.)
    const allowance = Math.floor(((state.creditsLeft ?? 0) - 50) / Math.max(1, (endM - now) / (24 * HOUR)));
    const cap = lg === 'NFL' ? Math.max(0, Math.min(ppNflSlateCost, (state.creditsLeft ?? 0) - 50)) : Math.max(0, Math.min(PP_DAILY_CREDITS, allowance));
    if (state.creditsLeft != null && cap < (lg === 'NFL' ? ppNflSlateCost : PP_DAILY_CREDITS)) console.log(`PrizePicks pull ${lg}: capped at ${cap} credits to stay on budget`);
    const pp = await oddsApiPrizePicks(lg, ODDS_KEY, cap);
    const wasToday = ppStore[lg]?.day === dayKey;
    ppStore[lg] = { day: dayKey, at: t, lines: pp.lines, books: pp.books, ud: pp.udLines, spent: pp.spent, events: pp.events, topped: lg === 'NFL', pregame: pregameDue ? dayKey : ppStore[lg]?.pregame, retried: thin || (wasToday && ppStore[lg]?.retried) };
    state.ppPulled[lg] = dayKey;
    if (pp.remaining != null && Number.isFinite(pp.remaining)) state.creditsLeft = pp.remaining;
  }
  if (ppStore[lg]?.day === dayKey) {
    ppLines.push(...ppStore[lg].lines.map((l) => ({ ...l, at: ppStore[lg].at })));
    bookLines.push(...(ppStore[lg].books || []));
    udLines.push(...(ppStore[lg].ud || []));
  }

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
  // Odds screen (game lines at ~10 books), paced so credits last to the end of the month.
  const active = lgGames.some((g) => g.state !== 'post' && new Date(g.start) - now < 30 * HOUR);
  const plan = boardPlan();
  // (soccer leagues are handled in soccerLeague() with leftover credits only)
  const lastBoard = boardStore[lg]?.at ? new Date(boardStore[lg].at).getTime() : 0;
  const due = plan.perDay >= 2 ? now - lastBoard >= plan.interval && inGameHours() : boardStore[lg]?.day !== dayKey && now.getUTCHours() >= 18;
  if (ODDS_KEY && active && plan.perDay >= 1 && due) {
    const b = await oddsApiBoard(lg, ODDS_KEY);
    if (b) {
      boardStore[lg] = { at: t, day: dayKey, events: b.events };
      if (b.remaining != null) state.creditsLeft = b.remaining;
    }
  }
  games.push(...lgGames);
  injuries.push(...inj);
  unknown[lg] = dk.unknownStats;
}
// College: only games the books have a line on (there are 100+ college basketball games some days).
// Lines are refreshed from ESPN's DraftKings odds for games in the next 36 hours.
async function collegeLeague(lg) {
  const span = lg === 'NCAAF' ? 7 : 1; // bowl season: football games are spread over the week
  // Also the last 2 days, so finished games are still seen and their game picks get graded.
  const days = Array.from({ length: span + 3 }, (_, d) => new Date(gameDay.getTime() + (d - 2) * 24 * HOUR));
  const lists = await Promise.all(days.map((d) => espnGames(lg, d)));
  const all = [];
  for (const g of lists.flat()) if (!all.find((x) => x.id === g.id)) all.push(g);
  const lgGames = all.filter((g) => g.lines || g.state !== 'pre'); // finished games stay so game picks can be graded
  await pool(lgGames.filter((g) => g.state !== 'post' && new Date(g.start) - now < 36 * HOUR), 6, async (g) => {
    const cur = await espnLiveLines(lg, g.id);
    if (cur && (cur.homeML != null || cur.spread != null)) g.lines = cur;
  });
  console.log(`${lg}: ${all.length} games, ${lgGames.length} with lines`);
  const teams = new Set(lgGames.flatMap((g) => [g.home.name, g.away.name]));
  injuries.push(...(await espnInjuries(lg)).filter((i) => teams.has(i.team)));
  games.push(...lgGames);
  unknown[lg] = [];
}

async function soccerLeague(lg) {
  // Soccer plays on weekends and midweek, so look 4 days ahead.
  const days = [0, 1, 2, 3].map((d) => new Date(gameDay.getTime() + d * 24 * HOUR));
  const lists = await Promise.all(days.map((d) => espnGames(lg, d)));
  const lgGames = [];
  for (const g of lists.flat()) if (!lgGames.find((x) => x.id === g.id)) lgGames.push(g);
  await pool(lgGames.filter((g) => g.state !== 'post'), 6, async (g) => {
    const cur = await espnLiveLines(lg, g.id);
    if (cur && (cur.homeML != null || cur.total != null)) g.lines = { ...(g.lines || {}), ...cur };
    // Lineups: posted about an hour before kickoff.
    if (g.state === 'in' || new Date(g.start) - now < 2 * HOUR) g.lineups = await espnLineups(lg, g.id);
    // Rest: days since each team's last match (any competition), for games in the next 2 days.
    if (new Date(g.start) - now < 48 * HOUR) {
      for (const side of ['home', 'away']) {
        const t = g[side];
        const k = `${lg}|${t.id}|${dayKey}`;
        if (!(k in restCache)) restCache[k] = await espnLastMatch(lg, t.id, g.start);
        const last = restCache[k];
        t.restDays = last ? Math.floor((new Date(g.start) - new Date(last.date)) / (24 * HOUR)) : null;
      }
    }
  });
  // Player props (one-way DraftKings prices, see sources.mjs) for matches in the next ~36 hours.
  // Pregame only: live soccer prices move by the minute and the app can't refresh one-way prices live.
  const soc = await espnDraftKingsSoccerProps(lg, lgGames.filter((g) => g.state === 'pre' && new Date(g.start) - now < 36 * HOUR).map((g) => g.id));
  dkProps.push(...soc.props);
  // Odds screen for soccer only when credits are left over after the main sports' needs.
  const active = lgGames.some((g) => g.state === 'pre' && new Date(g.start) - now < 30 * HOUR);
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const daysLeft = Math.max(1, (end - now) / (24 * HOUR));
  const spare = (state.creditsLeft ?? 0) - 40 - daysLeft * 16;
  if (ODDS_KEY && active && spare >= 3 && boardStore[lg]?.day !== dayKey && now.getUTCHours() >= 9) {
    const b = await oddsApiBoard(lg, ODDS_KEY);
    if (b) { boardStore[lg] = { at: t, day: dayKey, events: b.events }; if (b.remaining != null) state.creditsLeft = b.remaining; }
  }
  games.push(...lgGames);
  unknown[lg] = [];
}

for (const g of games) {
  g.homeB2B = b2b.has(`${g.league}|${g.home.abbr}`);
  g.awayB2B = b2b.has(`${g.league}|${g.away.abbr}`);
}

// Names for any prop athletes not on a roster we already have.
// Soccer has no roster feed, so the club comes from the athlete's team id matched to the match (refreshed weekly).
const gameByIdPre = new Map(games.map((g) => [g.id, g]));
const missingIds = [...new Set(dkProps.filter((p) => { const n = names[`${p.league}|${p.athleteId}`]; return !n || (isSoccer(p.league) && (!n.teamId || now - new Date(n.at || 0) > 7 * 24 * HOUR)); })
  .map((p) => `${p.league}|${p.athleteId}`))].slice(0, 400);
await pool(missingIds, 8, async (k) => {
  const [lg, id] = k.split('|');
  const a = await espnAthleteName(lg, id);
  if (a) names[k] = { name: a.name, key: normName(a.name), team: names[k]?.team || null, ...(isSoccer(lg) ? { teamId: a.teamId, at: t } : {}) };
});
for (const p of dkProps) {
  const n = names[`${p.league}|${p.athleteId}`]; const g = gameByIdPre.get(p.gameId);
  if (!n?.teamId || !g || !isSoccer(p.league)) continue;
  n.team = String(g.home.id) === n.teamId ? g.home.abbr : String(g.away.id) === n.teamId ? g.away.abbr : n.team;
}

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
const logs = {}, prevLogs = {}, prev2Logs = {};
for (const lg of leagues) {
  const lf = path.join(DATA, 'cache', `logs-${lg}.json`);
  const cache = readJSON(lf, {});
  const ids = [...new Set(dkProps.filter((p) => p.league === lg).map((p) => p.athleteId))];
  // Teammates who are out/doubtful today: their logs show which games the player played without them.
  const propTeams = new Set(dkProps.filter((p) => p.league === lg).map((p) => names[`${lg}|${p.athleteId}`]?.team).filter(Boolean));
  const outIds = [...new Set(injuries.filter((i) => i.league === lg && i.id && /^out$|doubtful/i.test(i.status || '')).map((i) => i.id))];
  // Players with an app pick whose game ended but no result yet: refresh their log so the pick can be graded.
  const toGrade = [...new Set(Object.values(picks).filter((k) => k.league === lg && !k.result && gameOver(k) && (!cache[k.athleteId] || new Date(cache[k.athleteId].at) < new Date(k.start).getTime() + 3 * HOUR)).map((k) => k.athleteId))];
  const todo = [...new Set([...toGrade.filter((id) => !cache[id] || now - new Date(cache[id].at) > 30 * 60e3), ...ids.filter((id) => !cache[id] || now - new Date(cache[id].at) > 12 * HOUR), ...outIds.filter((id) => !cache[id] || now - new Date(cache[id].at) > 24 * HOUR)])].slice(0, MAX_LOGS_PER_RUN);
  let logNames = null;
  await pool(todo, 6, async (id) => {
    const log = await espnGameLog(lg, id);
    if (log) { cache[id] = { at: t, games: log.games }; logNames ||= log.names; }
  });
  if (logNames) console.log(`ESPN ${lg} game log columns:`, logNames.join(','));
  for (const [id, v] of Object.entries(cache)) if (now - new Date(v.at) > 4 * 24 * HOUR) delete cache[id];
  writeJSON(lf, cache);
  logs[lg] = cache;
  // Last season's games (for "vs this team" splits). They never change, so keep them a week.
  if (!isSoccer(lg)) {
    const pf = path.join(DATA, 'cache', `logs-prev-${lg}.json`);
    const prev = readJSON(pf, {});
    const yr = new Date().getUTCMonth() >= 7 ? new Date().getUTCFullYear() : new Date().getUTCFullYear() - 1; // season start year
    const prevSeason = lg === 'NFL' ? yr - 1 : yr; // ESPN labels NBA/NHL seasons by the year they end
    const want = ids.filter((id) => !prev[id] || now - new Date(prev[id].at) > 7 * 24 * HOUR || !prev[id].dated).slice(0, 80);
    await pool(want, 6, async (id) => {
      const log = await espnGameLog(lg, id, { season: prevSeason, max: 110 });
      prev[id] = { at: t, dated: 1, games: log ? log.games : [] };
    });
    for (const [id, v] of Object.entries(prev)) if (now - new Date(v.at) > 10 * 24 * HOUR) delete prev[id];
    writeJSON(pf, prev);
    // Two seasons back, so most players reach 10 meetings with an opponent (NBA teams meet 2-4 times a year).
    const pf2 = path.join(DATA, 'cache', `logs-prev2-${lg}.json`);
    const prev2 = readJSON(pf2, {});
    const want2 = ids.filter((id) => !prev2[id] || now - new Date(prev2[id].at) > 30 * 24 * HOUR).slice(0, want.length > 40 ? 20 : 60);
    await pool(want2, 6, async (id) => {
      const log = await espnGameLog(lg, id, { season: prevSeason - 1, max: 110 });
      prev2[id] = { at: t, games: log ? log.games : [] };
    });
    for (const [id, v] of Object.entries(prev2)) if (now - new Date(v.at) > 40 * 24 * HOUR) delete prev2[id];
    writeJSON(pf2, prev2);
    prevLogs[lg] = prev; prev2Logs[lg] = prev2;
    if (want.length || want2.length) console.log(`${lg} older logs fetched: last season ${want.length}, two seasons back ${want2.length} (cached ${Object.keys(prev).length}/${Object.keys(prev2).length})`);
  }
}

function hitRates(league, athleteId, stat, line, oppAbbr) {
  const log = logs[league]?.[athleteId];
  if (!log) return null;
  const vals = log.games.map((g) => ({ v: g[stat], opp: g.opp, id: g.id })).filter((x) => x.v != null);
  if (!vals.length) return null;
  const rate = (arr) => (arr.length ? arr.filter((x) => x.v > line).length / arr.length : null);
  // vs today's opponent: this season + last season (same stat, same line).
  // Up to the last 10 meetings, going back two seasons.
  const seen = new Set(log.games.map((g) => g.id));
  const older = [...(prevLogs[league]?.[athleteId]?.games || []), ...(prev2Logs[league]?.[athleteId]?.games || [])]
    .filter((g) => !seen.has(g.id) && (seen.add(g.id), true)).map((g) => ({ v: g[stat], opp: g.opp, date: g.date })).filter((x) => x.v != null);
  const cur = log.games.map((g) => ({ v: g[stat], opp: g.opp, date: g.date })).filter((x) => x.v != null);
  const vsOpp = [...cur, ...older].filter((x) => x.opp && oppAbbr && x.opp.toUpperCase() === oppAbbr.toUpperCase()).slice(0, 10);
  const avg = (arr) => arr.reduce((s, x) => s + x.v, 0) / arr.length;
  return {
    l5: rate(vals.slice(0, 5)), l10: rate(vals.slice(0, 10)), l20: rate(vals.slice(0, 20)), n20: Math.min(20, vals.length),
    vsOpp: rate(vsOpp), vsOppN: vsOpp.length, vsOppHit: vsOpp.filter((x) => x.v > line).length,
    vsOppAvg: vsOpp.length ? Math.round(avg(vsOpp) * 10) / 10 : null, vsOppLast: vsOpp.map((x) => x.v), vsOppDates: vsOpp.map((x) => (x.date || '').slice(0, 10)),
    avg10: Math.round(avg(vals.slice(0, 10)) * 10) / 10,
    last10: vals.slice(0, 10).map((x) => x.v),
    ids: vals.slice(0, 20).map((x) => x.id), vals: vals.slice(0, 20).map((x) => x.v),
  };
}

// With / without a teammate who is out today, from both players' game logs (this season).
// A game counts as "without" when the player played and the teammate did not.
function withWithout(league, athleteId, stat, line, outList) {
  const log = logs[league]?.[athleteId];
  if (!log || !outList.length) return [];
  const usage = league === 'NBA' ? 'min' : league === 'NHL' ? 'toi' : null;
  const res = [];
  for (const o of outList) {
    const tl = logs[league]?.[o.id];
    if (!tl || !tl.games.length) continue; // hasn't played this season: the player's normal numbers already reflect it
    const theirs = new Set(tl.games.map((g) => g.id));
    // Their log holds their last 20 games; only compare over the span it covers.
    const since = tl.games.length >= 20 ? new Date(tl.games[tl.games.length - 1].date).getTime() : 0;
    const rows = log.games.filter((g) => g[stat] != null && new Date(g.date).getTime() >= since);
    const wo = rows.filter((g) => !theirs.has(g.id)), w = rows.filter((g) => theirs.has(g.id));
    if (wo.length < 3 || w.length < 3) continue;
    const sum = (arr, k) => { const v = arr.map((g) => g[k]).filter((x) => x != null); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; };
    res.push({ name: o.name, wo: { n: wo.length, hit: wo.filter((g) => g[stat] > line).length, avg: sum(wo, stat), use: usage ? sum(wo, usage) : null, vals: wo.slice(0, 10).map((g) => g[stat]) },
      w: { n: w.length, hit: w.filter((g) => g[stat] > line).length, avg: sum(w, stat), use: usage ? sum(w, usage) : null, vals: w.slice(0, 10).map((g) => g[stat]) } });
  }
  return res.sort((a, b) => Math.abs(b.wo.avg - b.w.avg) - Math.abs(a.wo.avg - a.w.avg)).slice(0, 2);
}

// ---------------- Official league injury reports: double-check ESPN ----------------
// NBA: the league's PDF. NFL: NFL.com's official report (Wed-Sat). NHL and soccer leagues publish none.
const officials = {};
if (leagues.includes('NBA')) officials.NBA = await nbaOfficialInjuries().catch(() => null);
if (leagues.includes('NFL')) officials.NFL = await nflOfficialInjuries().catch(() => null);
const official = officials.NBA; // kept for the log line below
{
  const rank = { Available: 0, Probable: 1, Questionable: 2, Doubtful: 3, Out: 4, 'Injured Reserve': 4 };
  for (const [lg, rep] of Object.entries(officials)) {
    if (!rep || rep.stale) continue;
    const espn = new Map(injuries.filter((i) => i.league === lg).map((i) => [i.key, i]));
    for (const [k, o] of Object.entries(rep.players)) {
      const e = espn.get(k);
      if (e) {
        e.official = o.status;
        // When the league's report is more serious than ESPN's, trust the league.
        if ((rank[o.status] ?? 0) > (rank[(e.status || '').replace(/-.*/, '')] ?? 0)) e.status = o.status;
      } else if (o.status !== 'Available') {
        const who = Object.values(names).find((n) => n.key === k);
        injuries.push({ league: lg, team: null, player: o.name, key: k, status: o.status, note: o.note || `Official ${lg} injury report`, official: o.status, teamAbbr: who?.team || null });
      }
    }
  }
}

// ---------------- NHL starting goalies: ESPN + Daily Faceoff ----------------
const goalies = leagues.includes('NHL') ? await nhlStartingGoalies().catch(() => null) : null;
const goalieByKey = new Map(Object.entries(goalies?.byTeam || {}).map(([ab, g]) => [g.key, { ...g, team: ab }]));
const goalieTeams = new Set(Object.keys(goalies?.byTeam || {}));

// ---------------- Build the prop list ----------------
const outByTeam = {};
const outIdsByTeam = {};
for (const i of injuries) if (i.id && i.team && /^out$|doubtful/i.test(i.status || '')) (outIdsByTeam[`${i.league}|${i.team}`] ||= []).push({ id: i.id, key: i.key, name: i.player });
for (const i of injuries) if (/^out$|doubtful/i.test(i.status || '')) (outByTeam[`${i.league}|${i.team}`] ||= []).push(i.player);
const injByKey = new Map(injuries.map((i) => [`${i.league}|${i.key}`, i]));
const ppIndex = new Map(ppLines.map((l) => [`${l.league}|${l.key}|${l.stat}`, l]));
const udIndex = new Map(udLines.map((l) => [`${l.league}|${l.key}|${l.stat}`, l]));
let flips = 0;
const gameById = new Map(games.map((g) => [g.id, g]));
const booksByKey = new Map();
for (const b of bookLines) (booksByKey.get(`${b.league}|${b.key}|${b.stat}`) || booksByKey.set(`${b.league}|${b.key}|${b.stat}`, []).get(`${b.league}|${b.key}|${b.stat}`)).push(b);
const BOOK_NAME = { hardrockbet: 'Hard Rock', fanduel: 'FanDuel', betmgm: 'BetMGM', williamhill_us: 'Caesars', pinnacle: 'Pinnacle', betrivers: 'BetRivers', espnbet: 'theScore', draftkings: 'DraftKings' };
// Second opinion: what the other sportsbooks think, measured at DraftKings' line.
// DraftKings ranked weakest on prop accuracy in the research, so its price is averaged with the others.
// We keep how far the other books were from DraftKings at pull time ("gap") and add it to DraftKings' live price,
// so later DraftKings moves (injury news) still count.
function consensus(p, key) {
  const rows = booksByKey.get(`${p.league}|${key}|${p.stat}`);
  if (!rows?.length) return null;
  const atDk = (b) => overProbAtLine(devig(b.over, b.under), b.line, p.line, p.stat);
  const dkSnap = rows.filter((b) => b.book === 'draftkings').map(atDk)[0];
  const others = [];
  const seen = new Set();
  for (const b of rows) {
    if (b.book === 'draftkings' || seen.has(b.book)) continue;
    // Prefer each book's line closest to DraftKings' line (alternate lines shift less accurately).
    const best = rows.filter((x) => x.book === b.book).sort((x, y) => Math.abs(x.line - p.line) - Math.abs(y.line - p.line))[0];
    seen.add(b.book);
    const f = atDk(best);
    if (f != null && Number.isFinite(f)) others.push({ book: BOOK_NAME[b.book] || b.book, line: best.line, fair: round(f), over: best.over, under: best.under });
  }
  if (!others.length) return null;
  // Sharper books count more: Pinnacle 2, FanDuel and Caesars 1.5, others 1, DraftKings itself 0.75.
  const WT = { Pinnacle: 2, FanDuel: 1.5, Caesars: 1.5 };
  const wsum = others.reduce((s, x) => s + (WT[x.book] || 1), 0);
  const avg = others.reduce((s, x) => s + x.fair * (WT[x.book] || 1), 0) / wsum;
  const gap = avg - (dkSnap ?? p.fairOver);
  const w = wsum / (wsum + 0.75); // DraftKings' own weight in the blend
  const fair = Math.min(0.97, Math.max(0.03, p.fairOver + gap * w));
  return { books: others, gap: round(gap), fair: round(fair) };
}

const props = dkProps.map((p) => {
  const who = names[`${p.league}|${p.athleteId}`] || {};
  const key = who.key || normName(who.name || '');
  const g = gameById.get(p.gameId);
  let side = null;
  if (g && who.team) side = g.home.abbr === who.team ? 'home' : g.away.abbr === who.team ? 'away' : null;
  const team = side ? g[side] : null;
  const opp = side ? g[side === 'home' ? 'away' : 'home'] : null;
  // Guard against a flipped Over/Under pair: compare with DraftKings' own prices from The Odds API at the same line.
  // ESPN gave a line but no price: use DraftKings' price from The Odds API (same line if listed, else DraftKings' main line).
  if (p.over == null && !p.est) {
    const dks = (booksByKey.get(`${p.league}|${key}|${p.stat}`) || []).filter((b) => b.book === 'draftkings' && (!b.gameId || b.gameId === p.gameId));
    const m = dks.find((b) => b.line === p.line) || dks.sort((a, b) => Math.abs(a.over - a.under) - Math.abs(b.over - b.under))[0];
    if (m) {
      // The price is from the morning pull. If DraftKings has moved the line since (ESPN shows the current line),
      // keep the current line and move the chance to it, and say which line the price was for.
      const f0 = devig(m.over, m.under);
      if (p.line != null && m.line !== p.line && f0 != null) { p.fairOver = overProbAtLine(f0, m.line, p.line, p.stat); p.snapLine = m.line; }
      else { p.line = m.line; p.fairOver = f0; }
      p.over = m.over; p.under = m.under; p.updated = m.at; p.priceVia = 'odds-api';
    }
  }
  // Still no DraftKings price: use the other sportsbooks priced in the same request (FanDuel, Caesars, BetMGM...)
  // at DraftKings' exact line. Their prices, cut removed, become the fair chance; each book is named in the app.
  // Pinnacle is left out here (it isn't bettable in most states). Same-line only: shifting alternate lines was less accurate.
  let alt = null;
  if (p.over == null && !p.est && p.line != null) {
    const ALT = ['fanduel', 'williamhill_us', 'betmgm', 'hardrockbet']; // books trey uses (BetRivers and theScore are hidden)
    const rows = (booksByKey.get(`${p.league}|${key}|${p.stat}`) || [])
      .filter((b) => ALT.includes(b.book) && (!b.gameId || b.gameId === p.gameId) && b.line === p.line && b.over != null && b.under != null);
    const per = ALT.map((bk) => rows.find((b) => b.book === bk)).filter(Boolean)
      .map((b) => ({ book: BOOK_NAME[b.book] || b.book, over: b.over, under: b.under, fair: devig(b.over, b.under), at: b.at })).filter((b) => b.fair != null);
    if (per.length) {
      const WT = { FanDuel: 1.5, Caesars: 1.5 };
      const wsum = per.reduce((s0, b) => s0 + (WT[b.book] || 1), 0);
      p.fairOver = per.reduce((s0, b) => s0 + b.fair * (WT[b.book] || 1), 0) / wsum;
      p.updated = per[0].at;
      alt = { book: per[0].book, over: per[0].over, under: per[0].under, books: per.map((b) => ({ book: b.book, over: b.over, under: b.under, fair: round(b.fair) })) };
    }
  }
  const dkSnap = (booksByKey.get(`${p.league}|${key}|${p.stat}`) || []).find((b) => b.book === 'draftkings' && b.line === p.line);
  if (dkSnap && p.over != null && p.under != null) {
    const direct = Math.abs(p.over - dkSnap.over) + Math.abs(p.under - dkSnap.under);
    const swapped = Math.abs(p.over - dkSnap.under) + Math.abs(p.under - dkSnap.over);
    if (swapped + 10 < direct && swapped <= 20) { [p.over, p.under] = [p.under, p.over]; p.fairOver = devig(p.over, p.under); flips++; }
  }
  const pp = ppIndex.get(`${p.league}|${key}|${p.stat}`);
  // A PrizePicks line is from the daily pull. If DraftKings' line has moved since, PrizePicks has probably moved too,
  // so we stop using that PrizePicks line (it would show a fake "line gap").
  const dkAtPull = dkSnap ? dkSnap.line : (booksByKey.get(`${p.league}|${key}|${p.stat}`) || []).find((b) => b.book === 'draftkings')?.line;
  const ppStale = !!pp && dkAtPull != null && dkAtPull !== p.line;
  const ppLine = pp && !ppStale ? pp.line : null;
  const line = ppLine ?? p.line;
  const ud = udIndex.get(`${p.league}|${key}|${p.stat}`);
  const mkt = alt ? { books: alt.books.map((b) => ({ book: b.book, line: p.line, fair: b.fair, over: b.over, under: b.under })), gap: 0, fair: round(p.fairOver) } : consensus(p, key);
  const fairDk = mkt ? mkt.fair : p.fairOver; // best estimate of the true chance at DraftKings' line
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
    market: mkt,
    dk: { line: p.line, over: p.over, under: p.under, ...(p.snapLine != null ? { snapLine: p.snapLine } : {}), fairOver: round(fairDk), dkFair: round(p.fairOver), openLine: p.openLine, openFairOver: round(p.openFairOver), updated: p.updated },
    ...(p.est ? { est: true, ladder: p.ladder } : {}),
    ...(alt ? { alt } : {}),
    // Live prices move every few minutes, so a live price ESPN hasn't touched in 30+ minutes is likely old.
    // (Pregame prices often sit unchanged for hours and still match DraftKings, so age alone isn't used there.)
    stale: g?.state === 'in' && oddsAgeMin(p.updated) > 30,
    pp: ppLine != null ? { line: ppLine, at: pp.at } : null,
    ppOld: ppStale ? { line: pp.line, at: pp.at, dkThen: dkAtPull } : null,
    ud: ud ? { line: ud.line } : null,
    line,
    fairOver: round(overProbAtLine(fairDk, p.line, line, p.stat)),
    injury: inj ? { status: inj.status, note: inj.note, official: inj.official || null } : null,
    goalie: p.stat === 'saves' && team && goalieTeams.has(team.abbr) ? (() => {
      const exp = goalies.byTeam[team.abbr];
      return { starter: exp.key === key, expected: exp.name, espn: exp.espn || null, df: exp.df || null, conflict: exp.conflict?.name || null };
    })() : null,
    teammatesOut: team ? (outByTeam[`${p.league}|${team.name}`] || []).filter((n) => normName(n) !== key).slice(0, 6) : [],
    without: team ? withWithout(p.league, p.athleteId, p.stat, line, (outIdsByTeam[`${p.league}|${team.name}`] || []).filter((o) => o.key !== key)) : [],
    hits: hitRates(p.league, p.athleteId, p.stat, line, opp?.abbr),
    seenFirst: first ? { line: first[1], fairOver: first[2] } : null,
  };
});
// Games ESPN gave no prices for at all, priced only through The Odds API: only the stats that request covered have prices.
for (const g of games) {
  if (g.pricedStats) continue;
  const ps = props.filter((p) => p.gameId === g.id);
  if (ps.some((p) => p.dk.over != null) && !dkProps.some((d) => d.gameId === g.id && d.over != null && d.priceVia !== 'odds-api'))
    { g.pricedStats = [...new Set(ps.filter((p) => p.dk.over != null || p.alt).map((p) => p.stat))]; g.pricedVia = 'odds-api'; }
}
// Games where prices came from The Odds API: stats it doesn't cover (longest reception, kicking points...) still have
// no price. Drop those instead of showing "DraftKings hasn't posted" on a game DraftKings has clearly priced.
{
  const before = props.length;
  for (let i = props.length - 1; i >= 0; i--) { const p = props[i]; const b = backfill[p.league]?.[p.gameId]; if (p.dk.over == null && !p.alt && b && (!b.stats || b.stats.includes(p.stat))) props.splice(i, 1); }
  if (before !== props.length) console.log(`Price backfill: hid ${before - props.length} props with no price in backfilled games`);
  const noTeam = props.filter((p) => !p.team).slice(0, 5).map((p) => `${p.league} ${p.player} (${p.athleteId}) game ${p.gameId}`);
  if (noTeam.length) console.log('Props with no team:', noTeam.join(' | '));
}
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
  } else if (isSoccer(league)) {
    // Soccer: everyone DraftKings prices is a likely starter or sub; shots line as a rough importance score.
    score = Math.max(lineOf('shots'), lineOf('sot') * 2, lineOf('saves'));
    key = true;
  } else {
    const yds = Math.max(lineOf('pass_yds'), lineOf('rush_yds'), lineOf('rec_yds'));
    score = yds;
    key = list.some((p) => p.stat === 'pass_yds') || yds >= 30;
  }
  for (const p of list) { p.role = key ? 'key' : 'bench'; p.importance = Math.round(score * 10) / 10; }
}

// ---------------- Stadium weather (outdoor football only), before picks are made so weather counts in them ----------------
const FACTORS_F = path.join(DATA, 'cache', 'factors.json');
const factorsCache = readJSON(FACTORS_F, {});
factorsCache.geo ||= {}; factorsCache.games ||= {}; factorsCache.days ||= {};
try { await addWeather(games, factorsCache); } catch (e) { console.log('Weather failed:', e.message); }

// ---------------- Self-learning: refit once a day from the graded history, then adjust today's chances ----------------
if (!learnModel || learnModel.v !== 2 || learnModel.day !== dayKey || (learnModel.graded < 50 && Object.keys(learnArchive).length >= 50)) {
  learnModel = { ...fitLearning(Object.values(learnArchive), now), day: dayKey, v: 2 };
  console.log(`Learning refit: ${learnModel.graded} graded picks, calibration=${learnModel.calOn} signals=${learnModel.sigOn}`, JSON.stringify(learnModel.cal), JSON.stringify(learnModel.weights), learnModel.check ? JSON.stringify(learnModel.check) : '');
}
for (const p of props) {
  const L = p.est ? null : learnFor(learnModel, p, gameById.get(p.gameId), 0.542);
  if (L) p.learn = L;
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

// ---------------- Team form for upcoming games (last 10, head-to-head, home/away), refreshed every 6 hours ----------------
{
  const tf = path.join(DATA, 'cache', 'teamform.json');
  const cache = readJSON(tf, {});
  const need = [];
  for (const g of games) {
    if (isSoccer(g.league) || g.state === 'post' || new Date(g.start) - now > 4 * 24 * HOUR) continue;
    for (const t of [g.home, g.away]) if (t.id) need.push(`${g.league}|${t.id}`);
  }
  const todo = [...new Set(need)].filter((k) => !cache[k] || now - new Date(cache[k].at) > 6 * HOUR).slice(0, 80);
  await pool(todo, 6, async (k) => {
    const [lg, id] = k.split('|');
    const list = await espnTeamSchedule(lg, id);
    if (list) cache[k] = { at: t, games: list.slice(0, 40) };
  });
  for (const k of Object.keys(cache)) if (now - new Date(cache[k].at) > 7 * 24 * HOUR) delete cache[k];
  writeJSON(tf, cache);
  const summary = (list) => {
    const l10 = list.slice(0, 10);
    const avg = (a, f) => (a.length ? Math.round((a.reduce((s, x) => s + f(x), 0) / a.length) * 10) / 10 : null);
    return { n: l10.length, w: l10.filter((x) => x.pf > x.pa).length, l: l10.filter((x) => x.pf < x.pa).length, pf: avg(l10, (x) => x.pf), pa: avg(l10, (x) => x.pa) };
  };
  let withForm = 0;
  for (const g of games) {
    if (isSoccer(g.league)) continue;
    const H = cache[`${g.league}|${g.home.id}`]?.games, A = cache[`${g.league}|${g.away.id}`]?.games;
    if (!H || !A) continue;
    const homeAt = H.filter((x) => x.home), awayAt = A.filter((x) => !x.home);
    const h2h = H.filter((x) => x.oppId === String(g.away.id)).slice(0, 5).map((x) => ({ date: (x.date || '').slice(0, 10), home: x.home, pf: x.pf, pa: x.pa }));
    g.form = {
      home: { last10: summary(H), atHome: summary(homeAt), last10Scores: H.slice(0, 10).map((x) => [x.pf, x.pa]) },
      away: { last10: summary(A), onRoad: summary(awayAt), last10Scores: A.slice(0, 10).map((x) => [x.pf, x.pa]) },
      h2h, // from the home team's side, this season
    };
    withForm++;
  }
  console.log(`Team form: ${withForm} games | ${todo.length} schedules refreshed`);
}

// ---------------- Odds screen, +EV and arbitrage ----------------
const gameFor = (lg, ev) => games.find((g) => g.league === lg && sameGame(g, ev.home_team, ev.away_team, ev.commence_time));
// The multi-book board is pulled once a day, but DraftKings' own line updates every 5 minutes from ESPN.
// Put the current DraftKings price into the board so the odds table, +EV and the game card all show the same number.
// If DraftKings has moved to a different spread or total since the morning, its old row is dropped (that bet is gone).
function syncDraftKings(g, ms) {
  const L = g.lines;
  if (!L || g.state !== 'pre' || !/draftkings/i.test(L.provider || '')) return;
  // If DraftKings has moved 2+ points since the board was pulled, the other books' morning prices are probably stale too:
  // keep the table, but don't compute +EV, arbs or a fair price from it (m.moved).
  const put = (m, vals) => {
    let r = m.rows.find((x) => x.book === 'draftkings');
    if (!r) { m.rows.push({ book: 'draftkings', ...vals }); return; }
    const before = devig(r.a, r.b), after = devig(vals.a, vals.b);
    if (before != null && after != null && Math.abs(before - after) >= 0.02) m.moved = true;
    Object.assign(r, vals); // keeps the row's time stamp, so the Pinnacle freshness check is unchanged
  };
  const drop = (m) => { if (m.rows.some((x) => x.book === 'draftkings')) m.moved = true; m.rows = m.rows.filter((x) => x.book !== 'draftkings'); };
  const fav = String(L.details || '').split(' ')[0];
  const sp = L.spread != null ? Math.abs(L.spread) : null;
  const homePt = sp == null ? null : sp === 0 ? 0 : fav === g.home.abbr ? -sp : fav === g.away.abbr ? sp : null;
  for (const m of ms) {
    if (m.market === 'Moneyline') {
      if (L.awayML == null || L.homeML == null) continue;
      if (m.sides.length === 3) { if (L.drawML != null) put(m, { a: L.awayML, b: L.homeML, c: L.drawML }); }
      else put(m, { a: L.awayML, b: L.homeML });
    } else if (m.market === 'Spread') {
      if (homePt == null) continue;
      if (Math.abs(m.point - -homePt) < 0.01 && L.awaySpreadOdds != null && L.homeSpreadOdds != null) put(m, { a: L.awaySpreadOdds, b: L.homeSpreadOdds });
      else drop(m);
    } else if (m.market === 'Total') {
      if (L.total == null) continue;
      if (Math.abs(m.point - L.total) < 0.01 && L.overOdds != null && L.underOdds != null) put(m, { a: L.overOdds, b: L.underOdds });
      else drop(m);
    }
  }
}
const allMarkets = [];
const boardAt = {};
for (const lg of leagues) {
  const st = boardStore[lg];
  if (!st?.events) continue;
  // Prices older than 18 hours aren't shown or used: lines move too much for an old snapshot to be a fair yardstick.
  if (!st.at || now - new Date(st.at) > 18 * HOUR) continue;
  boardAt[lg] = st.at;
  for (const ev of st.events) {
    if (new Date(ev.commence_time) <= now) continue; // started: these pregame prices are gone
    const g = gameFor(lg, ev);
    const label = g ? `${g.away.abbr} @ ${g.home.abbr}` : `${ev.away_team} @ ${ev.home_team}`;
    const ms = gameMarkets(ev);
    if (g) syncDraftKings(g, ms);
    for (const m of ms) {
      allMarkets.push({ ...m, id: `${lg}|${ev.id}|${m.market}|${m.point}`, league: lg, game: label, gameId: g?.id || null, start: ev.commence_time, kind: 'game' });
    }
  }
}
// Props: the once-a-day multi-book prices from the PrizePicks pull.
{
  const groups = new Map(), propOf = new Map();
  for (const b of bookLines) {
    if (b.at && now - new Date(b.at) > 30 * HOUR) continue; // old snapshot: not a fair yardstick any more (DraftKings' own row is refreshed below)
    const k = `${b.league}|${b.key}|${b.stat}`;
    if (!groups.has(k)) {
      const p = props.find((x) => x.league === b.league && x.key === b.key && x.stat === b.stat);
      const g = p ? gameById.get(p.gameId) : null;
      if (!g || g.state !== 'pre') continue;
      propOf.set(k, p);
      groups.set(k, { meta: { id: `${k}`, league: b.league, game: `${g.away.abbr} @ ${g.home.abbr}`, gameId: g.id, start: g.start, player: p.player, athleteId: p.athleteId, stat: b.stat, statLabel: STAT_LABEL[b.stat] || b.stat }, rows: [] });
    }
    groups.get(k).rows.push({ book: b.book, line: b.line, over: b.over, under: b.under, at: b.at });
  }
  // Same idea as game lines: put DraftKings' current price (updated every 5 minutes) in place of its snapshot row.
  for (const [k, grp] of groups) {
    const d = propOf.get(k)?.dk;
    if (!d || propOf.get(k).stale || d.over == null || d.under == null || d.line == null) continue;
    const old = grp.rows.filter((r) => r.book === 'draftkings');
    const same = old.find((r) => r.line === d.line);
    if (old.some((r) => r.line !== d.line)) grp.meta.moved = true;
    if (same) { const a = devig(same.over, same.under), b = devig(d.over, d.under); if (a != null && b != null && Math.abs(a - b) >= 0.02) grp.meta.moved = true; }
    grp.rows = grp.rows.filter((r) => r.book !== 'draftkings');
    grp.rows.push({ book: 'draftkings', line: d.line, over: d.over, under: d.under, at: same?.at });
  }
  for (const m of propMarkets([...groups.values()])) allMarkets.push({ ...m, id: `${m.id}|${m.point}` });
}
const scanned = scan(allMarkets);
const odds = {
  at: boardAt,
  propsAt: Object.fromEntries(leagues.map((lg) => [lg, ppStore[lg]?.day === dayKey ? ppStore[lg].at : null])),
  plan: boardPlan(),
  evs: scanned.evs.slice(0, 200),
  arbs: scanned.arbs.slice(0, 60),
  screen: scanned.best.filter((m) => m.kind === 'game'),
  propScreen: scanned.best.filter((m) => m.kind === 'prop'),
};

// ---------------- Track the app's own picks ----------------
// A pick = a starter's prop whose fair chance beats the default 54.2% break-even, before the game starts.
// While the game hasn't started we keep updating the "closing" chance for that same side and line,
// so after the game we know whether the pick beat the closing line (CLV) and whether it won.
const BE = 0.542;
for (const p of props) {
  const g = gameById.get(p.gameId);
  if (!g || g.state !== 'pre' || p.role !== 'key' || p.stale || p.fairOver == null || p.est || p.dk.snapLine != null) continue;
  if (p.injury && /out|doubtful|suspend/i.test(p.injury.status || '')) continue;
  if (p.goalie && !p.goalie.starter) continue;
  const id = `${p.gameId}|${p.athleteId}|${p.stat}`;
  const closeOver = overProbAtLine(p.dk.fairOver, p.dk.line, picks[id]?.line ?? p.line, p.stat);
  if (!picks[id]) {
    const side = p.fairOver >= 0.5 ? 'Over' : 'Under';
    const prob = side === 'Over' ? p.fairOver : 1 - p.fairOver;
    if (prob - BE <= 0) continue;
    if (prob > 0.62 && !p.pp) continue; // lopsided DraftKings line: PrizePicks likely posts a different one (the app doesn't rank these)
    picks[id] = { league: p.league, gameId: p.gameId, athleteId: p.athleteId, player: p.player, team: p.team, opp: p.opp, stat: p.stat, statLabel: p.statLabel,
      start: g.start, t, line: p.line, src: p.pp ? 'PrizePicks' : 'DraftKings', side, prob: round(prob), books: p.market?.books?.length || 0,
      sig: signalsOf(p, side, g, BE), adj: p.learn?.[side.toLowerCase()]?.adj ?? 0, learnOn: !!learnModel.active };
  }
  const k = picks[id];
  k.close = { t, prob: round(k.side === 'Over' ? closeOver : 1 - closeOver), dkLine: p.dk.line };
}
for (const [id, k] of Object.entries(picks)) {
  if (now - new Date(k.start) > 60 * 24 * HOUR) { delete picks[id]; continue; }
  if (!k.result && k.prob > 0.62 && k.src !== 'PrizePicks') { delete picks[id]; continue; }
  if (k.result || !gameOver(k)) continue;
  const games0 = logs[k.league]?.[k.athleteId]?.games || [];
  const row = games0.find((x) => x.id === k.gameId) || games0.find((x) => !x.id && Math.abs(new Date(x.date) - new Date(k.start)) < 12 * HOUR);
  if (row && row[k.stat] != null) {
    const v = row[k.stat];
    k.result = { value: v, outcome: v === k.line ? 'push' : (v > k.line) === (k.side === 'Over') ? 'win' : 'loss' };
  } else if (now - new Date(k.start) > 48 * HOUR) {
    k.result = { value: null, outcome: 'void' }; // didn't play or no stats: PrizePicks voids these
  }
}
for (const [id, k] of Object.entries(picks)) {
  if (!k.result || !['win', 'loss'].includes(k.result.outcome) || learnArchive[id]) continue;
  const started = now > new Date(k.start) && k.close?.prob != null && k.close.t !== k.t;
  learnArchive[id] = { start: k.start, league: k.league, stat: k.stat, side: k.side, src: k.src, p: k.prob, adj: k.adj ?? 0, sig: k.sig || null,
    y: k.result.outcome === 'win' ? 1 : 0, clv: started ? round(k.close.prob - k.prob) : null,
    // Made while learning was on: did the app still recommend it after learning (rec 1) or set it aside (rec 0)?
    ...(k.learnOn ? { rec: k.prob + (k.adj ?? 0) >= BE ? 1 : 0 } : {}) };
}
for (const [id, r] of Object.entries(learnArchive)) if (now - new Date(r.start) > 730 * 24 * HOUR) delete learnArchive[id];
function summarize(list) {
  const done = list.filter((k) => k.result && k.result.outcome !== 'void');
  const w = done.filter((k) => k.result.outcome === 'win').length, l = done.filter((k) => k.result.outcome === 'loss').length;
  // Closing line value only counts once the game has started (the last pregame price is the close).
  const clv = list.filter((k) => k.close?.prob != null && now > new Date(k.start) && k.close.t !== k.t);
  return {
    picks: list.length, wins: w, losses: l, pushes: done.length - w - l, pending: list.filter((k) => !k.result).length,
    winPct: w + l ? round(w / (w + l)) : null,
    expectedPct: done.length ? round(done.reduce((s, k) => s + k.prob, 0) / done.length) : null,
    clvAvg: clv.length ? round(clv.reduce((s, k) => s + (k.close.prob - k.prob), 0) / clv.length) : null,
    beatClose: clv.length ? round(clv.filter((k) => k.close.prob > k.prob + 0.001).length / clv.length) : null,
    clvN: clv.length,
  };
}
const allPicks = Object.values(picks);
// All-time player-pick record: each graded pick is counted once into permanent tallies, so the record keeps
// everything even after old picks are pruned (picks.json only holds 60 days). Backed up on the site and
// restored from there if the run's cache is ever lost.
const PT_F = path.join(DATA, 'props-alltime.json');
let propsAll = readJSON(PT_F, null);
if (!propsAll) {
  try { const r = await fetch('https://treysabeeney.github.io/Bet-finder/data/props-alltime.json', { signal: AbortSignal.timeout(15000) }); propsAll = r.ok ? await r.json() : null; } catch { propsAll = null; }
  propsAll ||= { since: null, counted: {}, tally: {} };
}
const emptyT = () => ({ w: 0, l: 0, p: 0, probSum: 0, n: 0, clvSum: 0, clvN: 0, beat: 0 });
for (const [id, k] of Object.entries(picks)) {
  if (!k.result || !['win', 'loss', 'push'].includes(k.result.outcome) || propsAll.counted[id]) continue;
  propsAll.counted[id] = 1;
  const hasClv = k.close?.prob != null && now > new Date(k.start) && k.close.t !== k.t;
  for (const key of ['all', `lg|${k.league}`, `side|${k.side}`]) {
    const o = (propsAll.tally[key] ||= emptyT());
    o[k.result.outcome === 'win' ? 'w' : k.result.outcome === 'loss' ? 'l' : 'p']++;
    o.probSum += k.prob; o.n++;
    if (hasClv) { o.clvSum += k.close.prob - k.prob; o.clvN++; if (k.close.prob > k.prob + 0.001) o.beat++; }
  }
  if (!propsAll.since || (k.t || k.start) < propsAll.since) propsAll.since = k.t || k.start;
}
for (const id of Object.keys(propsAll.counted)) if (!picks[id]) delete propsAll.counted[id];
writeJSON(PT_F, propsAll);
writeJSON(path.join(OUT, 'props-alltime.json'), propsAll);
// Same shape as summarize(): graded numbers from the permanent tallies, pending from the current picks.
const fromTally = (t, pendList) => {
  const o = t || emptyT();
  return { picks: o.w + o.l + o.p + pendList.filter((k) => !k.result).length, wins: o.w, losses: o.l, pushes: o.p, pending: pendList.filter((k) => !k.result).length,
    winPct: o.w + o.l ? round(o.w / (o.w + o.l)) : null, expectedPct: o.n ? round(o.probSum / o.n) : null,
    clvAvg: o.clvN ? round(o.clvSum / o.clvN) : null, beatClose: o.clvN ? round(o.beat / o.clvN) : null, clvN: o.clvN };
};
const record = {
  since: propsAll.since || allPicks.reduce((m, k) => (!m || k.t < m ? k.t : m), null),
  breakeven: BE,
  all: fromTally(propsAll.tally.all, allPicks),
  week: summarize(allPicks.filter((k) => now - new Date(k.start) < 7 * 24 * HOUR)),
  byLeague: Object.fromEntries(leagues.map((lg) => [lg, fromTally(propsAll.tally[`lg|${lg}`], allPicks.filter((k) => k.league === lg))])),
  bySide: { Over: fromTally(propsAll.tally['side|Over'], allPicks.filter((k) => k.side === 'Over')), Under: fromTally(propsAll.tally['side|Under'], allPicks.filter((k) => k.side === 'Under')) },
  byBooks: { checked: summarize(allPicks.filter((k) => k.books > 0)), dkOnly: summarize(allPicks.filter((k) => !k.books)) },
  // Pick types (sport + stat + PrizePicks/DraftKings line) the app stops ranking, only when the evidence is clear
  // (100+ graded picks): they win clearly less than break-even (95% one-sided test), or they lose to the closing
  // line by more than luck explains (t below -2.5). A tiny negative average alone isn't enough: on the replay test,
  // that older rule hid about 4 of 5 picks, including winning types, for a gain within normal luck.
  weak: (() => {
    const g = {};
    for (const k of allPicks) (g[`${k.league}|${k.stat}|${k.src}`] ||= []).push(k);
    const out = [];
    for (const [cat, list] of Object.entries(g)) {
      const s = summarize(list), n = s.wins + s.losses;
      const z = n ? (s.wins - n * BE) / Math.sqrt(n * BE * (1 - BE)) : 0;
      const cl = list.filter((k) => k.close?.prob != null && now > new Date(k.start) && k.close.t !== k.t).map((k) => k.close.prob - k.prob);
      const m = cl.length ? cl.reduce((a, b) => a + b, 0) / cl.length : 0;
      const sd = cl.length > 1 ? Math.sqrt(cl.reduce((a, b) => a + (b - m) ** 2, 0) / (cl.length - 1)) : 0;
      const t = sd ? m / (sd / Math.sqrt(cl.length)) : 0;
      if ((n >= 100 && z < -1.645) || (cl.length >= 100 && t < -2.5)) out.push({ cat, n: s.clvN, clv: s.clvAvg, winPct: s.winPct });
    }
    return out;
  })(),
  recent: allPicks.filter((k) => k.result && k.result.outcome !== 'void').sort((a, b) => new Date(b.start) - new Date(a.start))
    // last 4 days in full (the app's daily record needs all of yesterday), and at least 200
    .filter((k, i) => i < 200 || Date.now() - new Date(k.start) < 4 * 86400e3).slice(0, 3000)
    .map((k) => ({ player: k.player, league: k.league, stat: k.statLabel, side: k.side, line: k.line, prob: k.prob, close: k.close?.prob ?? null, value: k.result.value, outcome: k.result.outcome, start: k.start })),
};

const families = [];
for (const s of sourceLog) {
  const fam = s.name.replace(/ \d{8}$/, '');
  const cur = families.find((x) => x.name === fam);
  if (!cur) families.push({ name: fam, ok: s.ok, status: s.status, count: 1, fails: s.ok ? 0 : 1 });
  else { cur.count++; if (!s.ok) { cur.fails++; cur.status = s.status; } cur.ok = cur.ok || s.ok; }
}
if (officials.NFL) families.push({ name: `Official NFL injury report (week ${officials.NFL.week})`, ok: true, status: officials.NFL.stale ? 'last week, not used' : `${Object.keys(officials.NFL.players).length} players`, count: 1, fails: 0 });
if (goalies) families.push({ name: 'NHL starting goalies (ESPN + Daily Faceoff)', ok: goalieTeams.size > 0, status: `${goalieTeams.size} teams`, count: 1, fails: 0 });
if (official) families.push({ name: `Official NBA injury report (${official.at})`, ok: true, status: `${Object.keys(official.players).length} players`, count: 1, fails: 0 });
families.push({ name: 'PrizePicks lines (The Odds API, once a day)', ok: ppLines.length > 0, status: ppLines.length ? `${ppLines.length} lines` : 'none pulled yet today', count: 1, fails: 0 });
families.push({ name: 'Betting splits rows read', ok: splits.rows.length > 0, status: String(splits.rows.length), count: 1, fails: 0 });

// ---------------- Game factors: NFL stadium weather, NBA/NFL referee tendencies ----------------
{
  const ff = FACTORS_F, fc = factorsCache; // weather was added earlier, before picks
  try {
    const hist = {};
    for (const lg of ['NBA', 'NFL']) if (leagues.includes(lg)) hist[lg] = await updateRefHistory(lg, fc);
    await addRefs(games, fc);
    console.log(`Weather: ${games.filter((g) => g.wx).length} outdoor football games (${games.filter((g) => g.wx?.impact).length} with bad weather; ${games.filter((g) => g.roof).length} retractable roofs skipped) | referees assigned: ${games.filter((g) => g.refInfo).length} games | referee history: ${JSON.stringify(hist)}`);
  } catch (e) { console.log('Game factors failed:', e.message); }
  writeJSON(ff, fc);
}

// ---------------- More bets: team totals, halves/quarters/periods, scorers ----------------
// Two-sided markets: fair chance with DraftKings' cut removed. Team totals also get the app's lean from last-10 scoring.
// One-sided markets: estimated chance (price minus a typical 7% one-way cut) next to how often the player did it lately.
{
  const TT_THR = { NBA: 4, NFL: 3, NHL: 0.4 };
  const ONE_CUT = 0.07;
  const impl = (a) => (a == null ? null : a < 0 ? -a / (-a + 100) : 100 / (a + 100));
  for (const g of games) {
    const ex = extrasAll.filter((x) => x.gameId === g.id);
    if (!ex.length || g.state === 'post') continue;
    const ab = (id) => (id === g.home.id ? g.home.abbr : id === g.away.id ? g.away.abbr : null);
    const more = { teamTotals: [], periods: [], oneway: [], yesno: [] };
    for (const x of ex) {
      if (x.kind === 'teamTotal') {
        const team = ab(x.team); if (!team || x.fairOver == null) continue;
        const full = /^Team Total (Points|Goals)( \(Excl OT\))?$/.test(x.market);
        let proj = null, lean = null, implied = null;
        const F = g.form; const me = team === g.home.abbr ? F?.home?.last10 : F?.away?.last10, op = team === g.home.abbr ? F?.away?.last10 : F?.home?.last10;
        if (full && me?.n >= 5 && op?.n >= 5 && me.pf != null && op.pa != null) {
          proj = Math.round(((me.pf + op.pa) / 2) * 10) / 10;
          const thr = TT_THR[g.league];
          // Hockey has many lines per team, so compare with the goals the price implies, not with the line itself.
          // These don't count overtime; team form does (about 1 game in 5 adds a goal for one side), so take 0.1 off.
          if (g.league === 'NHL') { proj = Math.round((proj - 0.1) * 10) / 10; implied = Math.round(impliedMean(x.fairOver, x.line) * 10) / 10; }
          const d = proj - (implied ?? x.line);
          if (thr && Math.abs(d) >= thr - 1e-9) lean = d > 0 ? 'Over' : 'Under';
        }
        more.teamTotals.push({ market: x.market, team, line: x.line, over: x.over, under: x.under, fairOver: round(x.fairOver), proj, implied, lean });
      } else if (x.kind === 'total') more.periods.push({ market: x.market, kind: 'total', line: x.line, over: x.over, under: x.under, fairOver: round(x.fairOver) });
      else if (x.kind === 'spread' || x.kind === 'ml') { const A = ab(x.teamA), B = ab(x.teamB); if (A && B && x.fairA != null) more.periods.push({ market: x.market, kind: x.kind, teamA: A, teamB: B, pointA: x.pointA ?? null, a: x.a, b: x.b, fairA: round(x.fairA) }); }
      else if (x.kind === 'ml3') { const A = ab(x.teamA), B = ab(x.teamB); if (A && B) more.periods.push({ market: x.market, kind: 'ml3', teamA: A, teamB: B, a: x.a, b: x.b, c: x.c, fairA: round(x.fairA), fairB: round(x.fairB), fairC: round(x.fairC) }); }
      else if (x.kind === 'yesno') more.yesno.push({ market: x.market, yes: x.yes, no: x.no, fairYes: round(x.fairYes ?? impl(x.yes) * (1 - ONE_CUT)), est: x.fairYes == null });
      else if (x.kind === 'oneway') {
        const who = names[`${g.league}|${x.athleteId}`]; if (!who?.name) continue;
        const est = Math.max(0.01, impl(x.price) * (1 - ONE_CUT));
        // How often the player did it in recent games (only where the game log has the stat).
        const lg0 = (logs[g.league]?.[x.athleteId]?.games || []).slice(0, 10);
        let hit = null;
        if (x.code === 'goal' && lg0.some((r) => r.goals != null)) { const v = lg0.filter((r) => r.goals != null); hit = { k: v.filter((r) => r.goals >= 1).length, n: v.length }; }
        if (x.code === 'goal2' && lg0.some((r) => r.goals != null)) { const v = lg0.filter((r) => r.goals != null); hit = { k: v.filter((r) => r.goals >= 2).length, n: v.length }; }
        if (x.code === 'goal3' && lg0.some((r) => r.goals != null)) { const v = lg0.filter((r) => r.goals != null); hit = { k: v.filter((r) => r.goals >= 3).length, n: v.length }; }
        if (x.code.startsWith('ms:')) { const [, sc, nd] = x.code.split(':'); const v = lg0.filter((r) => r[sc] != null); if (v.length) hit = { k: v.filter((r) => r[sc] >= Number(nd)).length, n: v.length }; }
        if (x.code === 'dd' && lg0.some((r) => r.pts != null)) { const v = lg0.filter((r) => r.pts != null); hit = { k: v.filter((r) => [r.pts, r.reb, r.ast].filter((y) => y >= 10).length >= 2).length, n: v.length }; }
        if (x.code === 'td3' && lg0.some((r) => r.pts != null)) { const v = lg0.filter((r) => r.pts != null); hit = { k: v.filter((r) => [r.pts, r.reb, r.ast].filter((y) => y >= 10).length >= 3).length, n: v.length }; }
        // Stats-based chance, pulled hard toward the price (10 games is a small sample).
        const statsP = hit && hit.n >= 5 ? (hit.k + est * 10) / (hit.n + 10) : null;
        more.oneway.push({ market: x.market, code: x.code, need: x.need ?? null, player: who.name, team: who.team || null, price: x.price, est: round(est), hit, statsP: round(statsP),
          lean: statsP != null && statsP - est >= 0.03 ? 'Stats like it' : null });
      }
    }
    // Milestone ladders: keep the rungs people actually bet (chance between 8% and 92%).
    more.oneway = more.oneway.filter((x) => !x.code.startsWith('ms:') || (x.est >= 0.08 && x.est <= 0.92));
    more.oneway.sort((a, b) => a.market.localeCompare(b.market) || (a.code.startsWith('ms:') ? a.player.localeCompare(b.player) || a.need - b.need : b.est - a.est));
    if (g.league === 'NHL') more.teamTotals.sort((a, b) => a.team.localeCompare(b.team) || a.line - b.line); // the feed lists 0.5 after 4.5
    // The main team total is the line closest to a coin flip; the rest are alternate lines.
    for (const k of new Set(more.teamTotals.map((x) => `${x.market}|${x.team}`))) {
      const ls = more.teamTotals.filter((x) => `${x.market}|${x.team}` === k).sort((a, b) => a.line - b.line);
      ls.reduce((a, b) => (Math.abs(b.fairOver - 0.5) < Math.abs(a.fairOver - 0.5) ? b : a)).main = true;
    }
    if (more.teamTotals.length || more.periods.length || more.oneway.length || more.yesno.length) g.more = more;
  }
  console.log(`More bets: ${games.filter((g) => g.more).length} games | team totals ${games.reduce((s0, g) => s0 + (g.more?.teamTotals.length || 0), 0)} | period lines ${games.reduce((s0, g) => s0 + (g.more?.periods.length || 0), 0)} | scorer/special markets ${games.reduce((s0, g) => s0 + (g.more?.oneway.length || 0), 0)}`);
}

// ---------------- Game picks (total, spread, winner): log the last pregame pick, grade it after the final ----------------
// Uses site/lean.js, the exact code the app runs, so the record matches what people saw.
const GP_F = path.join(DATA, 'game-picks.json');
let gamePicks = readJSON(GP_F, null);
if (!gamePicks) {
  try {
    const r = await fetch('https://treysabeeney.github.io/Bet-finder/data/game-picks.json', { signal: AbortSignal.timeout(15000) });
    gamePicks = r.ok ? await r.json() : {};
  } catch { gamePicks = {}; }
}
let gameRecord = null;
try {
  const leanCtx = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'site', 'lean.js'), 'utf8'), leanCtx);
  for (const g of games) {
    if (g.state !== 'pre' || !g.lines || new Date(g.start) <= now) continue;
    for (const l of leanCtx.gameLeanCore(g, odds.screen) || []) {
      const pt = l.name === 'Total' ? Number(String(l.side).split(' ').pop()) : l.name === 'Spread' ? (/PK$/.test(l.side) ? 0 : Number(String(l.side).split(' ').pop())) : null;
      if (l.name !== 'Winner' && !Number.isFinite(pt)) continue;
      gamePicks[`${g.id}|${l.name}`] = { league: g.league, gameId: g.id, game: `${g.away.abbr} @ ${g.home.abbr}`, start: g.start, market: l.name, side: l.side, key: l.key, label: l.label, prob: round(l.prob), pt, t };
    }
    // Team totals (hockey and NBA): one pick per team, on the main line.
    for (const l of leanCtx.teamTotalLeans(g)) {
      gamePicks[`${g.id}|Team Total|${l.team}`] = { league: g.league, gameId: g.id, game: `${g.away.abbr} @ ${g.home.abbr}`, start: g.start, market: l.name, side: l.side, key: l.key, teamSide: l.teamSide, label: l.label, prob: round(l.prob), pt: l.line, t };
    }
  }
  const byId = new Map(games.map((g) => [g.id, g]));
  for (const [id, k] of Object.entries(gamePicks)) {
    if (now - new Date(k.start) > 120 * 24 * HOUR) { delete gamePicks[id]; continue; }
    if (k.result) continue;
    const g = byId.get(k.gameId);
    const hs = Number(g?.home?.score), as = Number(g?.away?.score);
    if (g && g.state === 'post' && Number.isFinite(hs) && Number.isFinite(as)) {
      let d;
      if (k.market === 'Team Total') {
        // Overtime doesn't count: a game that went past regulation was tied, so both teams had the loser's score.
        const ot = g.league === 'NHL' && /\/\s*(\d*OT|SO)\b/i.test(g.statusText || ''); // NBA team totals count overtime
        const goals = ot ? Math.min(hs, as) : k.teamSide === 'home' ? hs : as;
        d = (goals - k.pt) * (k.key === 'over' ? 1 : -1);
      } else if (k.market === 'Total') d = (hs + as - k.pt) * (k.key === 'over' ? 1 : -1);
      else if (k.market === 'Spread') d = (k.key === 'home' ? hs - as : as - hs) + k.pt;
      else d = k.key === 'home' ? hs - as : as - hs; // a soccer draw is a loss for a "to win" pick
      k.result = { home: hs, away: as, outcome: d > 0 ? 'win' : d < 0 ? 'loss' : 'push' };
    } else if (now - new Date(k.start) > 4 * 24 * HOUR) k.result = { outcome: 'void' };
  }
  // All-time tallies: each graded pick is counted once and kept even after the pick itself is pruned.
  const GT_F = path.join(DATA, 'game-picks-alltime.json');
  let allTime = readJSON(GT_F, null);
  if (!allTime) {
    try { const r = await fetch('https://treysabeeney.github.io/Bet-finder/data/game-picks-alltime.json', { signal: AbortSignal.timeout(15000) }); allTime = r.ok ? await r.json() : null; } catch { allTime = null; }
    allTime ||= { since: null, counted: {}, tally: {} };
  }
  for (const [id, k] of Object.entries(gamePicks)) {
    if (!k.result || !['win', 'loss', 'push'].includes(k.result.outcome) || allTime.counted[id]) continue;
    allTime.counted[id] = 1;
    const tk = `${k.league}|${k.market}|${k.label}`;
    const o = (allTime.tally[tk] ||= { w: 0, l: 0, p: 0 });
    o[k.result.outcome === 'win' ? 'w' : k.result.outcome === 'loss' ? 'l' : 'p']++;
    if (!allTime.since || k.start < allTime.since) allTime.since = k.start;
  }
  // "counted" only needs ids that could still be graded again (picks are pruned after 120 days).
  for (const id of Object.keys(allTime.counted)) if (!gamePicks[id]) delete allTime.counted[id];
  writeJSON(GT_F, allTime);
  writeJSON(path.join(OUT, 'game-picks-alltime.json'), allTime);
  const done = Object.values(gamePicks).filter((k) => k.result && ['win', 'loss', 'push'].includes(k.result.outcome));
  const tally = (list) => { const w = list.filter((k) => k.result.outcome === 'win').length, l = list.filter((k) => k.result.outcome === 'loss').length;
    return { w, l, p: list.length - w - l, winPct: w + l ? round(w / (w + l)) : null, said: list.length ? round(list.reduce((s, k) => s + k.prob, 0) / list.length) : null }; };
  const groups = {};
  for (const k of done) (groups[`${k.league}|${k.market}|${k.label}`] ||= []).push(k);
  gameRecord = {
    graded: done.length, pending: Object.values(gamePicks).filter((k) => !k.result).length, allTime: allTime.tally, since: allTime.since,
    byGroup: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, tally(v)])),
    recent: done.sort((a, b) => new Date(b.start) - new Date(a.start)).slice(0, 600)
      .map((k) => ({ league: k.league, game: k.game, start: k.start, market: k.market, side: k.side, label: k.label, prob: k.prob, outcome: k.result.outcome, score: `${k.result.away}-${k.result.home}` })),
  };
  console.log(`Game picks: ${gameRecord.graded} graded, ${gameRecord.pending} pending`);
} catch (e) { console.log('Game picks failed:', e.message); }
writeJSON(GP_F, gamePicks);
writeJSON(path.join(OUT, 'game-picks.json'), gamePicks);
record.games = gameRecord;

// ---------------- Lock of the Day: one per sport, chosen here so everyone sees the same one ----------------
// It waits until every game on the sport's slate has its data (priced props, or lines for college and soccer)
// and the top pick has held for 4 straight updates (~20 min), no earlier than 4 hours before the first game.
// If that never settles, it locks 45 minutes before the first game regardless. Once locked it never changes.
// Every lock is graded and kept forever for the Lock of the Day record.
let lockOut = { today: {}, record: null };
try {
  const LK_F = path.join(DATA, 'locks.json');
  let locks = readJSON(LK_F, null);
  if (!locks) {
    try { const r = await fetch('https://treysabeeney.github.io/Bet-finder/data/locks.json', { signal: AbortSignal.timeout(15000) }); locks = r.ok ? await r.json() : null; } catch { locks = null; }
    locks ||= { state: {}, list: {} };
  }
  const ptDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const LOCK_SPORTS = { NBA: ['NBA'], NFL: ['NFL'], NHL: ['NHL'], NCAAB: ['NCAAB'], NCAAF: ['NCAAF'], SOCCER: ['EPL', 'LALIGA', 'UCL'] };
  const PROP_SPORTS = new Set(['NBA', 'NFL', 'NHL']);
  const EARLIEST = 240, DEADLINE = 45;
  for (const [sp, lgs] of Object.entries(LOCK_SPORTS)) {
    const sg = games.filter((g) => lgs.includes(g.league));
    const pre = sg.filter((g) => g.state === 'pre' && new Date(g.start) > now);
    if (!pre.length) continue;
    const slate = pre.map((g) => ptDay(g.start)).sort()[0];
    const key = `${sp}|${slate}`;
    if (locks.list[key]) { lockOut.today[sp] = { lock: { key, ...locks.list[key] } }; continue; }
    const slateGames = sg.filter((g) => ptDay(g.start) === slate);
    const first = Math.min(...slateGames.map((g) => +new Date(g.start)));
    if (+now >= first) continue; // the slate already started before a lock was set: skip it
    const ids = new Set(slateGames.map((g) => g.id));
    let ready, best = null;
    if (PROP_SPORTS.has(sp)) {
      const priced = (g) => props.filter((p) => p.gameId === g.id && p.fairOver != null && !p.stale).length;
      ready = slateGames.every((g) => priced(g) >= 3);
      for (const [id, k] of Object.entries(picks)) {
        if (!ids.has(k.gameId) || k.result || k.close?.t !== t || k.close?.prob == null) continue;
        if ((k.sig || []).some((x) => x === 'questionable' || x === 'weatherOver')) continue; // never lock a pick that injury or weather news works against
        // Never lock an old line: the pick's line must still be the one posted now, DraftKings must sit within a point of it,
        // and the chance must be believable (a big stretch from DraftKings' line makes the estimate shaky).
        const cur = props.find((q) => q.gameId === k.gameId && q.athleteId === k.athleteId && q.stat === k.stat && !q.stale);
        if (!cur || cur.line !== k.line || Math.abs((k.close.dkLine ?? k.line) - k.line) > 1 || k.close.prob > 0.78) continue;
        if (!best || k.close.prob > best[1].close.prob) best = [id, k];
      }
    }
    if (!PROP_SPORTS.has(sp)) {
      const withLines = slateGames.filter((g) => g.lines && (g.lines.homeML != null || g.lines.total != null)).length;
      ready = withLines >= Math.ceil(slateGames.length * 0.9);
    }
    // College and soccer use game picks. A props sport falls back to its best game pick when no player prop is
    // priced (NFL props are often unpriced on the free feed), so the lock never goes missing.
    if (!best) {
      for (const [id, k] of Object.entries(gamePicks)) {
        if (!ids.has(k.gameId) || k.result || k.t !== t || !['Strong favorite', 'Lean'].includes(k.label)) continue;
        if (!best || k.prob > best[1].prob) best = [id, k];
      }
    }
    const st = locks.state[sp]?.slate === slate ? locks.state[sp] : { slate, cand: null, n: 0 };
    const cid = best?.[0] || null;
    st.n = cid && cid === st.cand ? st.n + 1 : cid ? 1 : 0; st.cand = cid;
    const mins = (first - now) / 60000;
    st.ready = ready; st.from = new Date(first - EARLIEST * 60000).toISOString(); st.locksBy = new Date(first - DEADLINE * 60000).toISOString(); st.first = new Date(first).toISOString();
    locks.state[sp] = st;
    if (cid && ((ready && st.n >= 4 && mins <= EARLIEST) || mins <= DEADLINE)) {
      const k = best[1];
      const g = games.find((x) => x.id === k.gameId);
      locks.list[key] = picks[cid]
        ? { sport: sp, slate, kind: 'prop', id: cid, pid: `${k.league}|${k.athleteId}|${k.stat}`, league: k.league, gameId: k.gameId, game: g ? `${g.away.abbr} @ ${g.home.abbr}` : '', player: k.player, team: k.team, stat: k.statLabel, side: k.side, line: k.line, prob: k.close.prob, start: k.start, at: t, why: ready ? 'all data in' : 'deadline' }
        : { sport: sp, slate, kind: 'game', id: cid, league: k.league, gameId: k.gameId, game: k.game, market: k.market, side: k.side, key: k.key, pt: k.pt, label: k.label, prob: k.prob, start: k.start, at: t, why: ready ? 'all data in' : 'deadline' };
      console.log(`Lock of the Day ${sp} ${slate}: ${JSON.stringify(locks.list[key]).slice(0, 220)}`);
      lockOut.today[sp] = { lock: { key, ...locks.list[key] } };
    } else lockOut.today[sp] = { pending: { slate, from: st.from, locksBy: st.locksBy, first: st.first, ready, steady: st.n } };
  }
  // Grade locks after the games.
  for (const L of Object.values(locks.list)) {
    if (L.result) continue;
    if (L.kind === 'prop') {
      const k = picks[L.id];
      if (k?.result) L.result = { outcome: k.result.outcome, value: k.result.value ?? null };
      else if (now - new Date(L.start) > 3 * 24 * HOUR) L.result = { outcome: 'void' };
    } else {
      const g = games.find((x) => x.id === L.gameId);
      const hs = Number(g?.home?.score), as = Number(g?.away?.score);
      if (g && g.state === 'post' && Number.isFinite(hs) && Number.isFinite(as)) {
        const d = L.market === 'Total' ? (hs + as - L.pt) * (L.key === 'over' ? 1 : -1) : L.market === 'Spread' ? (L.key === 'home' ? hs - as : as - hs) + L.pt : L.key === 'home' ? hs - as : as - hs;
        L.result = { outcome: d > 0 ? 'win' : d < 0 ? 'loss' : 'push', value: `${as}-${hs}` };
      } else if (now - new Date(L.start) > 4 * 24 * HOUR) L.result = { outcome: 'void' };
    }
  }
  const all = Object.entries(locks.list).map(([key, L]) => ({ key, ...L }));
  const tl = (list) => { const d = list.filter((L) => L.result && ['win', 'loss', 'push'].includes(L.result.outcome)); const w = d.filter((L) => L.result.outcome === 'win').length, l = d.filter((L) => L.result.outcome === 'loss').length; return { w, l, p: d.length - w - l, pending: list.filter((L) => !L.result).length }; };
  lockOut.record = { all: tl(all), bySport: Object.fromEntries(Object.keys(LOCK_SPORTS).map((sp) => [sp, tl(all.filter((L) => L.sport === sp))])), recent: all.sort((a, b) => new Date(b.start) - new Date(a.start)).slice(0, 60) };
  writeJSON(LK_F, locks);
  writeJSON(path.join(OUT, 'locks.json'), locks);
  console.log(`Locks: ${JSON.stringify(Object.fromEntries(Object.entries(lockOut.today).map(([sp, v]) => [sp, v.lock ? 'locked' : `waiting (ready ${v.pending.ready}, steady ${v.pending.steady})`])))} | record ${JSON.stringify(lockOut.record.all)}`);
} catch (e) { console.log('Lock of the Day failed:', e.message); }

const latest = {
  updated: t,
  locks: lockOut,
  leagues,
  sources: families,
  oddsApiCreditsLeft: state.creditsLeft ?? null,
  games,
  injuries,
  props,
  splits: splits.rows,
  record,
  learn: (() => {
    const { day, ...m } = learnModel;
    const done = Object.values(learnArchive);
    // Same picks, scored two ways: the plain market chance vs. the chance after learning (only picks made while learning was on).
    const withAdj = done.filter((r) => r.adj);
    return { ...m, archived: done.length, adjustedPicks: withAdj.length,
      adjustedWin: withAdj.length ? round(withAdj.reduce((s, r) => s + r.y, 0) / withAdj.length) : null,
      adjustedSaid: withAdj.length ? round(withAdj.reduce((s, r) => s + r.p + r.adj, 0) / withAdj.length) : null,
      propsAdjusted: props.filter((p) => p.learn).length,
      // Since learning switched on: picks it still recommended vs. picks it set aside, graded.
      sinceOn: (() => {
        const on = done.filter((r) => r.rec === 0 || r.rec === 1);
        const t = (l) => ({ n: l.length, w: l.filter((r) => r.y).length, winPct: l.length ? round(l.filter((r) => r.y).length / l.length) : null });
        return on.length ? { kept: t(on.filter((r) => r.rec === 1)), setAside: t(on.filter((r) => r.rec === 0)), since: on.reduce((m, r) => (!m || r.start < m ? r.start : m), null) } : null;
      })() };
  })(),
  odds,
  dkTypes: dkTypeMap,
  unknownStats: unknown,
};
writeJSON(path.join(OUT, 'latest.json'), latest);

// ---------------- Closing lines (for "did you beat the close?" on your own bets) ----------------
// The last DraftKings price seen before each game starts. Frozen once the game begins; kept 4 days.
{
  const cf = path.join(DATA, 'cache', 'closing.json');
  const closing = readJSON(cf, {});
  const startOf = new Map(games.map((g) => [g.id, g.start]));
  for (const g of games) {
    if (g.state !== 'pre' || !g.lines || new Date(g.start) <= now) continue;
    const L = g.lines;
    closing[`G|${g.id}`] = { t, start: g.start, homeSpread: L.spread ?? null, homeSpreadOdds: L.homeSpreadOdds ?? null, awaySpreadOdds: L.awaySpreadOdds ?? null,
      awayML: L.awayML ?? null, homeML: L.homeML ?? null, drawML: L.drawML ?? null, total: L.total ?? null, overOdds: L.overOdds ?? null, underOdds: L.underOdds ?? null };
  }
  for (const p of props) {
    const st = startOf.get(p.gameId);
    if (p.live || p.stale || !st || new Date(st) <= now || p.dk?.fairOver == null) continue;
    closing[`P|${p.league}|${p.athleteId}|${p.stat}`] = { t, start: st, line: p.dk.line, fairOver: round(p.dk.fairOver) };
  }
  for (const [k, v] of Object.entries(closing)) if (now - new Date(v.start) > 4 * 24 * HOUR) delete closing[k];
  writeJSON(cf, closing);
  // Only closed (started) games go to the app.
  writeJSON(path.join(OUT, 'closing.json'), Object.fromEntries(Object.entries(closing).filter(([, v]) => new Date(v.start) <= now)));
}
writeJSON(path.join(DATA, 'history.json'), history);
// ---------------- Phone alerts (ntfy) ----------------
{
  const af = path.join(DATA, 'cache', 'alerts.json');
  const store = readJSON(af, {});
  const res = await sendAlerts(buildAlerts({ odds, props, games, history, now, BE }), store, { topic: process.env.NTFY_TOPIC, now });
  writeJSON(af, store);
  console.log(`Alerts: ${res.fresh} new, ${res.sent} sent${res.seeded ? ' (first run: remembered, not sent)' : ''}${process.env.NTFY_TOPIC ? '' : ' (alerts off: no NTFY_TOPIC)'}${res.error ? ' error ' + res.error : ''}`);
}
writeJSON(path.join(DATA, 'picks.json'), picks);
writeJSON(BACKFILL_F, backfill);
writeJSON(ARCHIVE_F, learnArchive);
writeJSON(path.join(OUT, 'learn-archive.json'), learnArchive);
writeJSON(MODEL_F, learnModel);
writeJSON(path.join(DATA, 'cache', 'board.json'), boardStore);
for (const k of Object.keys(restCache)) if (!k.endsWith(dayKey)) delete restCache[k];
writeJSON(path.join(DATA, 'cache', 'rest.json'), restCache);
writeJSON(path.join(DATA, 'state.json'), state);
writeJSON(path.join(DATA, 'cache', 'prizepicks.json'), ppStore);
writeJSON(path.join(DATA, 'cache', 'athletes.json'), names);

console.log(`Games ${games.length} | DraftKings props ${dkProps.length} | PrizePicks lines ${ppLines.length} | matched ${props.filter((p) => p.pp).length} | with hit rates ${props.filter((p) => p.hits).length} | injuries ${injuries.length} | splits rows ${splits.rows.length} | credits left ${state.creditsLeft ?? '?'}`);
for (const lg of leagues) {
  const ages = props.filter((p) => p.league === lg).map((p) => oddsAgeMin(p.dk.updated)).sort((a, b) => a - b);
  if (ages.length) console.log(`Odds age ${lg}: ${ages.length} props, median ${Math.round(ages[ages.length >> 1])} min, stale ${props.filter((p) => p.league === lg && p.stale).length}`);
}
console.log('App pick record:', JSON.stringify(record.all), '| with other books:', props.filter((p) => p.market).length, 'props');
console.log('Other-book sample:', props.filter((p) => p.market).slice(0, 3).map((p) => `${p.player} ${p.stat} ${p.dk.line} DK ${p.dk.dkFair} -> ${p.dk.fairOver} [${p.market.books.map((b) => b.book + ' ' + b.line + ' ' + b.fair).join(', ')}]`).join(' | '));
console.log(`Odds screen: ${odds.screen.length} game markets, ${odds.propScreen.length} prop markets | +EV ${scanned.evs.length} | arbs ${scanned.arbs.length} | board pulls/day ${odds.plan.perDay} | board at ${JSON.stringify(boardAt)}`);
console.log('Top +EV:', odds.evs.slice(0, 5).map((e) => `${e.game} ${e.player || ''} ${e.market} ${e.point ?? ''} ${e.side} ${e.book} ${e.price} fair ${e.fairOdds} EV ${(e.ev * 100).toFixed(1)}% (${e.fairSrc})`).join(' | '));
console.log('Arbs:', odds.arbs.slice(0, 3).map((a) => `${a.game} ${a.market} ${a.point ?? ''} ${a.a.book} ${a.a.price} / ${a.b.book} ${a.b.price} = ${(a.profit * 100).toFixed(2)}%`).join(' | '));
console.log(`Over/Under flips corrected: ${flips} | PrizePicks lines set aside as stale: ${props.filter((p) => p.ppOld).length} | Underdog lines: ${udLines.length} | NFL official report: ${officials.NFL ? (officials.NFL.stale ? 'last week (not used)' : Object.keys(officials.NFL.players).length + ' players, week ' + officials.NFL.week) : 'not read'} | NHL goalies: ${goalieTeams.size} teams${goalies?.dfOk ? ' (ESPN + Daily Faceoff)' : ' (ESPN only)'} | official NBA injury report: ${official ? Object.keys(official.players).length + ' players (' + official.at + ')' : 'not read'}`);
console.log('Unknown stat names:', JSON.stringify(unknown));
console.log('Sample players:', props.slice(0, 5).map((p) => `${p.player} (${p.team}, ${p.role})`).join(', '));
for (const s of families) console.log(`${s.ok ? 'OK  ' : 'FAIL'} ${s.name} (${s.count} calls, ${s.fails} failed) ${s.fails ? s.status : ''}`);
